import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CalEvent, EventsData } from "../src/types.ts";
import { extractFromEmail } from "./scanner/extract-email.ts";
import { extractFromVenue, getLlmAttempts } from "./scanner/extract.ts";
import { hasLlm, isQuotaExhausted } from "./scanner/llm.ts";
import { closeBrowser } from "./scanner/fetchers.ts";
import { Balancer } from "./scanner/balance.ts";
import { makeGateRunner } from "./scanner/gates.ts";
import { parseEventDate } from "../src/lib/dates.ts";
import { VENUES } from "./scanner/venues.ts";
import { writeScanOutputs, type ScanResult } from "./scanner/write-outputs.ts";

const EVENTS_PATH = resolve("src/data/events.json");
const STATE_PATH = resolve("scripts/scanner/scan-state.json");
const RESULT_PATH = resolve("scripts/scanner/.scan-result.json");

interface Rejection {
  venue: string;
  event: string;
  date: string;
  reason: string;
  source: "json-ld" | "llm" | "email";
}

async function main(): Promise<void> {
  // Without a working LLM key, ~90 of the venues and the newsletter inbox are
  // skipped. Say so loudly: this went unnoticed for weeks in Nov 2026.
  if (!hasLlm()) {
    console.warn(
      "::warning::No LLM key set (GOOGLE_API_KEY works on the free tier) — only venues with feeds/JSON-LD will be scanned; newsletters skipped.",
    );
  }

  const events = JSON.parse(readFileSync(EVENTS_PATH, "utf8")) as EventsData;
  const now = new Date();
  const todayISO = now.toISOString().slice(0, 10);
  const year = now.getFullYear();

  let removed: CalEvent[] = [];
  try {
    removed = JSON.parse(readFileSync(resolve("scripts/scanner/removed-events.json"), "utf8")) as CalEvent[];
  } catch {
    // No removals recorded yet.
  }
  const runGate = makeGateRunner(events, todayISO, year, removed);
  // One venue's share of the calendar counts what's already there, so the cap
  // holds across weekly runs instead of resetting each one.
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const balancer = new Balancer();
  for (const w of events.weeks) {
    for (const e of w.events) {
      const d = parseEventDate(e.date);
      if (d && d >= startOfToday) balancer.count(e);
    }
  }
  const admit = (e: CalEvent): string | null => balancer.admit(e);
  const accepted: CalEvent[] = [];
  const rejected: Rejection[] = [];
  const perVenue: Record<
    string,
    {
      accepted: number;
      rejected: number;
      source: "json-ld" | "llm" | "none";
      error?: string;
    }
  > = {};

  // Round-robin: venues whose LLM turn came longest ago go first, so the
  // small free-tier quota rotates across the whole list over successive
  // runs instead of always burning on the same top of the list.
  let scanState: Record<string, string> = {};
  try {
    scanState = JSON.parse(readFileSync(STATE_PATH, "utf8")) as Record<string, string>;
  } catch {
    /* first run */
  }
  // SCAN_VENUES="IFC Center, Light Industry" reads only those venues (and
  // skips newsletters): a quick test of a venue's reading.
  const only = (process.env.SCAN_VENUES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const unknown = only.filter((n) => !VENUES.some((v) => v.name.toLowerCase() === n));
  if (unknown.length) throw new Error(`SCAN_VENUES names no venue called: ${unknown.join(", ")}`);
  const venuesOrdered = [...VENUES]
    .filter((v) => only.length === 0 || only.includes(v.name.toLowerCase()))
    .sort((a, b) => (scanState[a.name] ?? "").localeCompare(scanState[b.name] ?? ""));

  // Stop reading venues in time to save what was found. The CI step has an
  // hour; a run that hit it (Gemini busy all afternoon, Dec 4 2026) saved
  // nothing. Venues not reached keep their older turn, so they go first next
  // run.
  const venueBudgetMs = Number(process.env.SCAN_VENUE_MINUTES ?? 40) * 60000;
  const started = Date.now();
  let notReached: string[] = [];

  for (const [i, venue] of venuesOrdered.entries()) {
    if (Date.now() - started > venueBudgetMs) {
      notReached = venuesOrdered.slice(i).map((v) => v.name);
      console.log(
        `::warning::Out of time for venues: ${notReached.length} left for the next run (${notReached.slice(0, 8).join(", ")}${notReached.length > 8 ? ", …" : ""})`,
      );
      break;
    }
    console.log(`→ ${venue.name} · ${venue.url}`);
    perVenue[venue.name] = { accepted: 0, rejected: 0, source: "none" };
    try {
      const candidates = await extractFromVenue(venue, todayISO);
      if (candidates.length > 0) {
        perVenue[venue.name].source = candidates[0].source;
      }
      console.log(
        `   extracted ${candidates.length} candidates (${perVenue[venue.name].source})`,
      );
      // Earliest first, so a venue's cap keeps its next dates.
      candidates.sort(
        (a, b) => (parseEventDate(a.event.date)?.getTime() ?? 0) - (parseEventDate(b.event.date)?.getTime() ?? 0),
      );
      for (const c of candidates) {
        const gate = runGate(c);
        const tooMany = gate.pass ? admit(c.event) : null;
        if (gate.pass && !tooMany) {
          accepted.push({ ...c.event, sourceVenue: venue.name } as CalEvent);
          perVenue[venue.name].accepted += 1;
        } else {
          rejected.push({
            venue: venue.name,
            event: c.event.event,
            date: c.event.date,
            reason: tooMany ?? gate.reason ?? "unknown",
            source: c.source,
          });
          perVenue[venue.name].rejected += 1;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`   FAILED: ${msg}`);
      perVenue[venue.name].error = msg;
    }
  }

  // Email/newsletter pipeline (opt-in via IMAP secrets)
  let emailAccepted = 0;
  let emailRejected = 0;
  try {
    const emailCandidates = only.length ? [] : await extractFromEmail(todayISO);
    for (const c of emailCandidates) {
      const gate = runGate(c);
      const tooMany = gate.pass ? admit(c.event) : null;
      if (gate.pass && !tooMany) {
        accepted.push(c.event);
        emailAccepted += 1;
      } else {
        rejected.push({
          venue: c.emailFrom,
          event: c.event.event,
          date: c.event.date,
          reason: tooMany ?? gate.reason ?? "unknown",
          source: "email",
        });
        emailRejected += 1;
      }
    }
    if (emailAccepted + emailRejected > 0) {
      perVenue["_email"] = {
        accepted: emailAccepted,
        rejected: emailRejected,
        source: "llm",
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`   email pipeline FAILED: ${msg}`);
  }

  for (const name of getLlmAttempts()) {
    scanState[name] = now.toISOString();
  }

  const result: ScanResult = {
    ranAt: now.toISOString(),
    accepted,
    rejected,
    perVenue,
    scanState,
  };
  // Persist the raw result (untracked) so CI can reconcile it onto the
  // latest main before pushing, avoiding events.json merge conflicts.
  writeFileSync(RESULT_PATH, JSON.stringify(result) + "\n", "utf8");

  const { acceptedTotal } = writeScanOutputs(events, result);

  console.log(
    `\nDONE · accepted ${acceptedTotal} · flagged ${rejected.length} for review`,
  );
  const unread = Object.values(perVenue).filter((v) => v.source === "none").length;
  if (isQuotaExhausted() || !hasLlm()) {
    // The run still commits what it found, but this shows on the Actions run
    // page instead of a quiet green check.
    console.log(
      `::warning::LLM unavailable for part of this run — ${unread} of ${VENUES.length} venues read nothing and newsletters were skipped. Check the provider errors above (Gemini daily quota or retired model names: set GEMINI_MODELS).`,
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await closeBrowser();
  });

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CalEvent, EventsData } from "../../src/types.ts";
import { collapseRuns } from "./dedupe.ts";
import { mergeIntoEvents } from "./merge.ts";
import { eventProblems } from "./event-rules.ts";
import { seriesPrefixes } from "../../src/lib/title.ts";

const EVENTS_PATH = resolve("src/data/events.json");
const REVIEW_PATH = resolve("scripts/scanner/candidates-review.json");
const SUMMARY_PATH = resolve("scripts/scanner/last-run.json");
const STATE_PATH = resolve("scripts/scanner/scan-state.json");

export interface Rejection {
  venue: string;
  event: string;
  date: string;
  reason: string;
  source: string;
}

export type PerVenue = Record<
  string,
  { accepted: number; rejected: number; source: string; error?: string }
>;

export interface ScanResult {
  ranAt: string;
  accepted: CalEvent[];
  rejected: Rejection[];
  perVenue: PerVenue;
  scanState: Record<string, string>;
}

// Merge a run's accepted events onto a base calendar and write all four
// tracked scanner outputs. Used both by the live scan (base = current
// events.json) and by reconcile-scan (base = freshly-pulled origin/main),
// so a scan's results apply cleanly no matter what else landed on main.
export function writeScanOutputs(base: EventsData, result: ScanResult): {
  acceptedTotal: number;
} {
  const year = new Date(result.ranAt).getFullYear();

  writeFileSync(STATE_PATH, JSON.stringify(result.scanState, null, 2) + "\n", "utf8");

  const { data: mergedRaw, skippedDuplicates } = mergeIntoEvents(
    base,
    result.accepted,
    year,
  );
  const { data: collapsed } = collapseRuns(mergedRaw, year);

  // A new event that breaks one of the calendar's own rules goes to review
  // instead of into the file: the workflow won't push a calendar that fails
  // validate-events.ts, so one bad title used to sink the whole run.
  const before = new Set(base.weeks.flatMap((w) => w.events.map((e) => e.uid)));
  const series = seriesPrefixes(collapsed.weeks.flatMap((w) => w.events.map((e) => e.event)));
  const setAside: Rejection[] = [];
  const merged: EventsData = {
    ...collapsed,
    weeks: collapsed.weeks
      .map((w) => ({
        ...w,
        events: w.events.filter((e) => {
          if (before.has(e.uid)) return true;
          const problems = eventProblems(e, series);
          if (!problems.length) return true;
          setAside.push({ venue: e.venue ?? e.where, event: e.event, date: e.date, reason: `breaks a calendar rule: ${problems[0]}`, source: "scan" });
          return false;
        }),
      }))
      .filter((w) => w.events.length > 0),
  };
  if (setAside.length) console.warn(`Set aside ${setAside.length} new event(s) that break the calendar's rules (see candidates-review.json).`);
  writeFileSync(EVENTS_PATH, JSON.stringify(merged, null, 2) + "\n", "utf8");
  const rejected = [...result.rejected, ...setAside];
  writeFileSync(REVIEW_PATH, JSON.stringify(rejected, null, 2) + "\n", "utf8");

  const acceptedTotal = result.accepted.length - skippedDuplicates.length - setAside.length;
  writeFileSync(
    SUMMARY_PATH,
    JSON.stringify(
      {
        ranAt: result.ranAt,
        acceptedTotal,
        rejectedTotal: rejected.length,
        duplicatesSkipped: skippedDuplicates.map((s) => ({
          event: s.event.event,
          date: s.event.date,
          duplicateOf: s.duplicateOf.event,
        })),
        perVenue: result.perVenue,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  return { acceptedTotal };
}

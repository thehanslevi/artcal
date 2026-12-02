// Hold the stored calendar to the rules the scanner now applies on the way in:
//
//   - not art (karaoke, closures, a bakery pop-up) or not in New York
//     (a tour stop upstate)          → removed-events.json, so it stays off;
//   - a venue taken off the scanner   → removed-events.json, same;
//   - one venue's share over the caps in scripts/scanner/balance.ts
//                                     → dropped. These are real events, so
//     they aren't recorded as removed: if a kept one falls off later, the
//     next scan may bring one back.
//
// Only today onward is touched; past weeks are history.
//
//   npx tsx scripts/balance-events.ts            rewrite src/data/events.json
//   npx tsx scripts/balance-events.ts --dry-run  list what would change
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CalEvent, EventsData } from "../src/types.ts";
import { parseEventDate, today as startOfToday } from "../src/lib/dates.ts";
import { balanceUpcoming } from "./scanner/balance.ts";
import { canonicalVenueName } from "./scanner/venue-identity.ts";
import { ELSEWHERE_RE, NOT_ART_RE } from "./scanner/gates.ts";

const EVENTS = resolve("src/data/events.json");
const REMOVED = resolve("scripts/scanner/removed-events.json");
const dry = process.argv.includes("--dry-run");

/** Venues taken off the event scanner on purpose. They can stay in the Directory. */
const OFF_CALENDAR: Record<string, string> = {
  "Brooklyn Shoe Space":
    "Brooklyn Shoe Space is off the event calendar (2026-11-30): its repeating shoe classes were the largest source of things to make. Still in the Directory.",
};

const data = JSON.parse(readFileSync(EVENTS, "utf8")) as EventsData;
const removed = JSON.parse(readFileSync(REMOVED, "utf8")) as (CalEvent & { why: string; removedOn: string })[];
const today = startOfToday();
const todayISO = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const upcoming = (e: CalEvent) => {
  const d = parseEventDate(e.date);
  return d !== null && d >= today;
};

function whyRemove(e: CalEvent): string | null {
  const off = OFF_CALENDAR[e.venue ?? ""];
  if (off) return off;
  if (NOT_ART_RE.test(e.event)) return "Not an art event (a venue's bar night, closure or pop-up)";
  if (ELSEWHERE_RE.test(e.event) || ELSEWHERE_RE.test(e.where)) return "Not in New York City";
  return null;
}

// One name per venue on what's stored, too (see venue-identity.ts).
let renamed = 0;
for (const e of data.weeks.flatMap((w) => w.events)) {
  if (!upcoming(e) || !e.venue) continue;
  const name = canonicalVenueName(e.venue, e.url);
  if (name !== e.venue) {
    console.log(`rename  ${e.date.padEnd(11)} ${e.venue} → ${name}`);
    if (!dry) e.venue = name;
    renamed += 1;
  }
}

const gone = new Set<CalEvent>();
for (const e of data.weeks.flatMap((w) => w.events)) {
  if (!upcoming(e)) continue;
  const why = whyRemove(e);
  if (!why) continue;
  gone.add(e);
  removed.push({ ...e, why, removedOn: todayISO });
  console.log(`remove  ${e.date.padEnd(11)} ${e.event} · ${e.venue ?? e.where}\n        ${why}`);
}

const { dropped } = balanceUpcoming(
  data.weeks.flatMap((w) => w.events).filter((e) => !gone.has(e)),
  today,
);
for (const { event: e, why } of dropped) {
  gone.add(e);
  console.log(`drop    ${e.date.padEnd(11)} ${e.event} · ${e.venue ?? e.where} (${why})`);
}

if (!dry && (gone.size || renamed)) {
  data.weeks = data.weeks
    .map((w) => ({ ...w, events: w.events.filter((e) => !gone.has(e)) }))
    .filter((w) => w.events.length > 0);
  writeFileSync(EVENTS, JSON.stringify(data, null, 2) + "\n");
  writeFileSync(REMOVED, JSON.stringify(removed, null, 2) + "\n");
}
console.log(
  `${dry ? "Would take" : "Took"} ${gone.size} upcoming events off: ` +
    `${gone.size - dropped.length} removed for good, ${dropped.length} over a venue's share; ${renamed} venue names tidied.`,
);

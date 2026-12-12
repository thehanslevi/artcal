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
import { canonicalVenueName, isScannedVenue, scannedVenueFor, scannedVenueNamed } from "./scanner/venue-identity.ts";
import { VENUES } from "./scanner/venues.ts";
import { placeOf } from "./scanner/merge.ts";
import { stripVenuePrefix } from "../src/lib/venue.ts";
import { DATE_TITLE_RE, ELSEWHERE_RE, NOT_ART_RE, unwantedCraftClass } from "./scanner/gates.ts";
import { offCalendar } from "./scanner/off-calendar.ts";
import { regularScreening } from "./scanner/cinema.ts";

const EVENTS = resolve("src/data/events.json");
const REMOVED = resolve("scripts/scanner/removed-events.json");
const dry = process.argv.includes("--dry-run");


const data = JSON.parse(readFileSync(EVENTS, "utf8")) as EventsData;
const removed = JSON.parse(readFileSync(REMOVED, "utf8")) as (CalEvent & { why: string; removedOn: string })[];
const today = startOfToday();
const todayISO = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// The week on screen still shows its past days, so this week's are tidied too.
const weekAgo = new Date(today.getTime() - 7 * 86400000);
const upcoming = (e: CalEvent) => {
  const d = parseEventDate(e.date);
  return d !== null && d >= weekAgo;
};

function whyRemove(e: CalEvent): string | null {
  const off = offCalendar(e);
  if (off) return off;
  if (unwantedCraftClass(e)) return "No pottery, jewelry or shoemaking classes on the calendar (H.R.L., 2026-12-03)";
  if (NOT_ART_RE.test(e.event)) return "Not an art event (a venue's bar night, closure or pop-up)";
  if (ELSEWHERE_RE.test(e.event) || ELSEWHERE_RE.test(e.where)) return "Not in New York City";
  if (DATE_TITLE_RE.test(e.event)) return "Title is only a date: the listing's name wasn't read";
  return null;
}

// A past listing read as next year's ("Dec 9" read on Dec 10 became Dec 9
// 2027). More than seven months out with no sign of that year on its link is
// one of those; they come off without being recorded, so a real one returns.
function misdated(e: CalEvent): boolean {
  const d = parseEventDate(e.date);
  if (!d) return false;
  const horizon = new Date(today);
  horizon.setMonth(horizon.getMonth() + 7);
  return d > horizon && !(e.url ?? "").includes(String(d.getFullYear()));
}

// One name per venue on what's stored, too (see venue-identity.ts): an event
// on a scanned venue's own site, or under a spelling of its name, gets that
// venue's name and location line, the same as a new one does in merge.ts.
let renamed = 0;
for (const e of data.weeks.flatMap((w) => w.events)) {
  if (!upcoming(e) || !e.venue) continue;
  const byHost = VENUES.find((v) => v.name === scannedVenueFor(e.url)) ?? null;
  const scanned = byHost && isScannedVenue(e.venue, byHost.name) ? byHost : scannedVenueNamed(e.venue);
  const place = scanned ? placeOf(e.where, scanned) : null;
  const name = place ? place.venue : canonicalVenueName(e.venue, e.url);
  const title = stripVenuePrefix(e.event, name);
  if (name !== e.venue || (place && place.where !== e.where) || title !== e.event) {
    console.log(`rename  ${e.date.padEnd(11)} ${e.venue} | ${e.where} | ${e.event}\n     →  ${name} | ${place?.where ?? e.where} | ${title}`);
    if (!dry) {
      e.venue = name;
      e.event = title;
      if (place) Object.assign(e, { where: place.where, neighborhood: place.neighborhood, address: place.address });
    }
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

let misread = 0;
for (const e of data.weeks.flatMap((w) => w.events)) {
  if (!upcoming(e) || gone.has(e) || !misdated(e)) continue;
  gone.add(e);
  misread += 1;
  console.log(`drop    ${e.date.padEnd(11)} ${e.event} · ${e.venue ?? e.where} (a past listing read as next year)`);
}

// A cinema's ordinary showtimes come off without being recorded as removed:
// the gate keeps them out, and a showtime that later gains a Q&A can return.
let screenings = 0;
for (const e of data.weeks.flatMap((w) => w.events)) {
  if (!upcoming(e) || gone.has(e)) continue;
  const why = regularScreening(e);
  if (!why) continue;
  gone.add(e);
  screenings += 1;
  console.log(`drop    ${e.date.padEnd(11)} ${e.event} · ${e.venue ?? e.where} (${why})`);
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
    `${gone.size - dropped.length - screenings - misread} removed for good, ${dropped.length} over a venue's share, ${screenings} regular screenings, ${misread} misdated; ${renamed} venue names tidied.`,
);

import type { CalEvent } from "../../src/types.ts";
import { saysMidnight } from "../../src/lib/dates.ts";
import { tidyTitle } from "../../src/lib/title.ts";

/**
 * What's wrong with one event by the calendar's rules, or [] if nothing.
 * scripts/validate-events.ts enforces these on the whole file; the scanner
 * applies them to each new event so one bad listing is set aside for review
 * instead of failing the run (Dec 2026: "Movement Research at the Judson
 * Church - AoC" repeated its venue and blocked 449 events from landing).
 * Each rule corresponds to a bug that actually shipped.
 */
export function eventProblems(e: CalEvent, series: Set<string>): string[] {
  const out: string[] = [];
  // Naming: the title is the event, never the venue. 66% carried a redundant
  // "Venue: " prefix, which made the calendar sort by venue instead of by event.
  if (!e.event?.trim()) out.push("empty title");
  else if (e.venue && e.event.toLowerCase().startsWith(e.venue.toLowerCase())) {
    out.push(`title repeats its venue "${e.venue}"`);
  }
  // The title is the name of the thing, not its billing (src/lib/title.ts).
  if (e.event?.trim()) {
    const tidy = tidyTitle(e.event, { series });
    if (tidy !== e.event) out.push(`title should read "${tidy}"`);
  }
  // Display string: a street address in `where` makes rows unscannable.
  if (/\d{5}|USA|United States/i.test(e.where)) out.push(`postal cruft in where "${e.where}"`);
  // Markup and entities leaked from scrapes and rendered raw on the site.
  for (const f of ["event", "where", "note"] as const) {
    const v = e[f];
    if (typeof v === "string" && /&[a-z]+;|&#\d+;|<\/?[a-z]+>/i.test(v)) out.push(`unescaped markup in ${f}`);
  }
  // Times: a listing with no time stored as T00:00 printed "12am".
  if (e.start === "00:00" && !saysMidnight(e.event, e.note)) {
    out.push(
      "start 00:00 shows as 12am. If the listing gives no time, set start and end to null; if it starts at midnight, say so in the title or note",
    );
  }
  // Links: every event should be clickable from the calendar and the ICS feed.
  if (e.url && !/^https?:\/\//.test(e.url)) out.push(`bad url ${e.url}`);
  return out;
}

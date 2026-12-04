import type { CalEvent } from "../../src/types.ts";
import { formatEventDate } from "../../src/lib/dates.ts";
import { classifyEvent } from "./classify.ts";
import type { Venue } from "./venues.ts";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * A program list under year headings, one program per line:
 *
 *   2026
 *   January 20 : Early Films by Pat O'Neill [https://…/patoneill]
 *   March 14 : The Poem of the Hayachine Valley [https://…] presented by …
 *
 * Light Industry keeps every program it has ever run on one page this way,
 * oldest first, so a model reading its first 30k characters saw only past
 * programs and returned nothing. This reads it exactly and keeps upcoming
 * dates. Takes page text from pageText(); needs at least five such lines.
 */
export function extractYearHeadedList(text: string, venue: Venue, todayISO: string): CalEvent[] {
  const today = new Date(todayISO + "T00:00:00");
  const maxAhead = new Date(today);
  maxAhead.setMonth(maxAhead.getMonth() + 18);
  const line = new RegExp(`^(${MONTHS.join("|")})\\s+(\\d{1,2})\\s*:\\s*([^\\[]+?)\\s*(?:\\[(https?:[^\\]]+)\\]\\s*(.*))?$`, "i");
  let year: number | null = null;
  let matched = 0;
  const out: CalEvent[] = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (/^20\d\d$/.test(l)) {
      year = Number(l);
      continue;
    }
    const m = l.match(line);
    if (!m || year === null) continue;
    matched += 1;
    const mo = MONTHS.indexOf(m[1]!.toLowerCase());
    const d = Number(m[2]);
    const when = new Date(year, mo, d);
    if (when < today || when > maxAhead) continue;
    const title = m[3]!.replace(/\s+/g, " ").trim();
    const rest = (m[5] ?? "").trim();
    const { mode, category } = classifyEvent(title, venue.defaultMode, venue.category);
    out.push({
      day: DAY[when.getDay()] ?? "",
      date: formatEventDate(year, mo, d),
      event: title,
      where: venue.whereTemplate,
      cost: "TBD",
      category,
      flag: null,
      mode,
      start: null,
      end: null,
      // "presented by …", "introduced by Hilton Als", "presented with …"
      note: /^(presented|introduced) (by|with)\s/i.test(rest) ? rest.charAt(0).toUpperCase() + rest.slice(1) + "." : null,
      url: m[4] ?? venue.url,
    } as CalEvent);
  }
  return matched >= 5 ? out : [];
}

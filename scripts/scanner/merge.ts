import { randomBytes } from "node:crypto";
import { publicUrl } from "./public-url.ts";
import type { CalEvent, EventsData, Week } from "../../src/types";
import { findDuplicateOf } from "./dedupe";
import { canonicalVenueName, venueOfSource } from "./venue-identity.ts";
import type { Venue } from "./venues.ts";
import { cleanText } from "../../src/lib/entities";
import { parseVenue, stripVenuePrefix } from "../../src/lib/venue";
import { seriesPrefixes, tidyTitle } from "../../src/lib/title";
import { isPublicNote } from "../../src/lib/notes";
import {
  formatWeekRange,
  parseEventDate as parseStoredDate,
  parseWeekRange as parseStoredWeek,
  saysMidnight,
} from "../../src/lib/dates";

/**
 * Opaque and permanent. Never derive a uid from date, title, or venue: the
 * whole point is that it survives those changing. Assigned once, here, the
 * first time an event enters the file.
 */
function newUid(): string {
  return "e_" + randomBytes(6).toString("hex");
}

// Stored dates carry their year when it isn't 2026 ("Jan 23 2027"), and so do
// week labels; the shared readers in src/lib/dates.ts handle both. The year
// argument is kept for callers but no longer decides anything.
function parseEventDate(dateStr: string, _year: number): Date | null {
  return parseStoredDate(dateStr);
}

function parseWeekRange(label: string, _year: number): { start: Date; end: Date } | null {
  return parseStoredWeek(label);
}

function weekLabelFor(date: Date): string {
  // Sunday-anchored 7-day windows
  const dow = date.getDay(); // 0 = Sun
  const start = new Date(date);
  start.setDate(date.getDate() - dow);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return formatWeekRange(start, end);
}

export interface MergeResult {
  data: EventsData;
  skippedDuplicates: { event: CalEvent; duplicateOf: CalEvent }[];
}

export function mergeIntoEvents(
  existing: EventsData,
  accepted: CalEvent[],
  year: number,
): MergeResult {
  const weeks = [...existing.weeks];
  const skippedDuplicates: MergeResult["skippedDuplicates"] = [];
  // Which prefixes name a series is a question about the whole file, stored
  // and incoming together.
  const series = seriesPrefixes([
    ...weeks.flatMap((w) => w.events.map((e) => e.event)),
    ...accepted.map((e) => e.event),
  ]);

  for (const event of accepted) {
    const d = parseEventDate(event.date, year);
    if (!d) continue;

    // Final dedupe net: unlike the gate check (which runs against the file
    // as it was at scan start), this also catches two candidates from the
    // same run duplicating each other.
    const dup = findDuplicateOf(event, weeks.flatMap((w) => w.events));
    if (dup) {
      skippedDuplicates.push({ event, duplicateOf: dup });
      continue;
    }

    // Try to find an existing week containing this date
    let targetIndex = weeks.findIndex((w) => {
      const range = parseWeekRange(w.label, year);
      if (!range) return false;
      return d >= range.start && d <= range.end;
    });

    if (targetIndex === -1) {
      // Create a new week
      const label = weekLabelFor(d);
      const newWeek: Week = { label, events: [] };
      // Insert in chronological order
      const insertAt = weeks.findIndex((w) => {
        const range = parseWeekRange(w.label, year);
        return range ? range.start > d : false;
      });
      if (insertAt === -1) {
        weeks.push(newWeek);
        targetIndex = weeks.length - 1;
      } else {
        weeks.splice(insertAt, 0, newWeek);
        targetIndex = insertAt;
      }
    }

    // Normalize on the way in, so a scrape can't reintroduce "Venue: Title"
    // prefixes, paste a full postal address into the display string, or carry
    // entities and tags through. Every source passes here, whatever its
    // extractor remembered to decode.
    const { sourceVenue, ...rest } = event as CalEvent & { sourceVenue?: string };
    const parts = placeOf(cleanText(event.where), venueOfSource(parseVenue(cleanText(event.where)).venue, sourceVenue));
    const normalized: CalEvent = {
      ...rest,
      event: tidyTitle(stripVenuePrefix(cleanText(event.event), parts.venue), { series }),
      note: typeof event.note === "string" && isPublicNote(cleanText(event.note)) ? cleanText(event.note) : null,
      where: parts.where,
      venue: parts.scanned ? parts.venue : canonicalVenueName(parts.venue, event.url),
      url: publicUrl(event.url, parts.venue),
      neighborhood: parts.neighborhood,
      address: parts.address,
    };
    if (normalized.start === "00:00" && !saysMidnight(normalized.event, normalized.note)) {
      normalized.start = null;
      normalized.end = null;
    }
    const withUid: CalEvent = normalized.uid
      ? normalized
      : { ...normalized, uid: newUid() };
    weeks[targetIndex] = {
      ...weeks[targetIndex],
      events: [...weeks[targetIndex].events, withUid].sort(byDateAsc(year)),
    };
  }

  const isoDate = new Date().toISOString().slice(0, 10);
  return { data: { lastVerified: isoDate, weeks }, skippedDuplicates };
}

function byDateAsc(year: number) {
  return (a: CalEvent, b: CalEvent) => {
    const da = parseEventDate(a.date, year);
    const db = parseEventDate(b.date, year);
    if (!da || !db) return 0;
    return da.getTime() - db.getTime();
  };
}

/**
 * Where an event is, spelled one way per venue. An event read off a venue's
 * own page is at that venue unless the page names another place, so it gets
 * the venue's name and neighbourhood, not the page's spelling of the day
 * ("Caveat NYC", "Judson Meeting Room", "34 W 37th St"). Shared by stored
 * events in balance-events.ts.
 */
export function placeOf(where: string, scanned: Venue | null) {
  const parts = parseVenue(where);
  if (!scanned) return { ...parts, scanned: false };
  const name = scanned.name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  const tpl = parseVenue(scanned.whereTemplate);
  // A venue with several sites: the page naming another borough ("Staten
  // Island Makerspace" from Makerspace NYC) keeps that borough.
  const borough = `${parts.venue} ${parts.neighborhood ?? ""}`.match(/\b(staten island|the bronx|bronx|queens|manhattan|brooklyn)\b/i)?.[1];
  const elsewhere = borough && !new RegExp(borough, "i").test(scanned.name + " " + scanned.whereTemplate) ? borough.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
  const neighborhood = elsewhere ?? tpl.neighborhood ?? parts.neighborhood;
  return {
    venue: name,
    neighborhood,
    address: elsewhere ? parts.address : (tpl.address ?? parts.address),
    where: [name, neighborhood].filter(Boolean).join(", "),
    scanned: true,
  };
}

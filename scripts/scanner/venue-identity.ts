import type { CalEvent } from "../../src/types.ts";
import { hostOf } from "../../src/lib/host.ts";
import { VENUES, type Venue } from "./venues.ts";
import { PLATFORM_HOST_RE } from "./page-text.ts";

/**
 * One venue, one name. The model writes `where` however the page does, so
 * one place reached the calendar as "NYC Resistor", "NYC Resistor 87 Third
 * Avenue Brooklyn" and "NYCResistor 87 3rd Ave Brooklyn" — three venues to
 * the per-venue caps, which let it have 19 classes in two months.
 *
 * The website an event links to is steadier: map each scanned venue's own
 * host to its name, but only hosts that belong to exactly one scanned venue
 * (two share greenwichhouse.org; eventbrite.com and luma.com host everyone).
 */
const HOST_TO_VENUE: Map<string, string> = (() => {
  const seen = new Map<string, Set<string>>();
  for (const v of VENUES) {
    for (const u of [v.url, ...(v.altSources ?? []).map((a) => a.url)]) {
      const h = hostOf(u);
      // A booking platform (luma.com, eventbrite.com) hosts everyone, even
      // when only one scanned venue's page is on it.
      if (!h || PLATFORM_HOST_RE.test(h)) continue;
      const names = seen.get(h) ?? new Set<string>();
      names.add(v.name);
      seen.set(h, names);
    }
  }
  const out = new Map<string, string>();
  for (const [h, names] of seen) if (names.size === 1) out.set(h, [...names][0]!);
  return out;
})();

/** The scanned venue whose own website this link is on, if exactly one. */
export function scannedVenueFor(url: string | null | undefined): string | null {
  return HOST_TO_VENUE.get(hostOf(url)) ?? null;
}

const squash = (s: string): string => s.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");

/** "NYC Resistor 87 Third Avenue Brooklyn" → "NYC Resistor": a street address glued on with no comma. */
export function withoutAddress(name: string): string {
  const m = name.match(/^(.{3,}?)\s+\d+[a-z]?\s+(?:[a-z0-9]+\s+){0,3}(?:st|street|ave|avenue|rd|road|blvd|pl|place|ln|lane|dr|drive|way|broadway|bowery)\b.*$/i);
  return m ? m[1]!.trim() : name;
}

/**
 * The name to show: the address taken off, and when what's left is the
 * scanned venue's own name spelled another way, that venue's name.
 */
// Names a venue goes by on its booking platform.
const ALIASES: [RegExp, string][] = [[/^modega\b/i, "Mover's Bodega"]];

export function canonicalVenueName(venue: string, url: string | null | undefined): string {
  const bare = withoutAddress(venue);
  for (const [re, name] of ALIASES) if (re.test(bare)) return name;
  const scanned = scannedVenueFor(url);
  if (scanned && squash(bare) === squash(scanned)) return scanned;
  return bare;
}

/** Whose share of the calendar an event counts against. */
export function balanceKey(e: CalEvent): string {
  return (scannedVenueFor(e.url) ?? squash(withoutAddress(e.venue || e.where.split(",")[0] || ""))).toLowerCase();
}

// Words too common to tell two venues apart ("Brooklyn", "Center", "Arts").
const GENERIC_WORDS = new Set([
  "the", "and", "for", "nyc", "new", "york", "brooklyn", "queens", "manhattan", "bronx", "harlem",
  "art", "arts", "center", "centre", "church", "museum", "studio", "studios", "house", "foundation",
  "gallery", "library", "space", "school", "theater", "theatre", "hall", "music", "film", "society",
  "room", "presents", "project", "public", "community", "workshop", "lab", "laboratory", "street",
  "park", "city", "square", "garden", "island", "lincoln", "jamaica", "performing", "bushwick",
]);

const wordsOf = (name: string): string[] =>
  name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/['’]s\b/g, "").split(/[^a-z0-9]+/).filter((w) => w && !["the", "of", "nyc", "at"].includes(w));

/** Every word of one name is in the other: "Caveat" / "Caveat NYC", "ErF" / "ERF Gallery". */
function sameWords(a: string, b: string): boolean {
  const wa = wordsOf(a), wb = new Set(wordsOf(b));
  const wbArr = [...wb], waSet = new Set(wa);
  return (wa.length > 0 && wa.every((w) => wb.has(w))) || (wbArr.length > 0 && wbArr.every((w) => waSet.has(w)));
}

function distinctiveWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !GENERIC_WORDS.has(w));
}

/**
 * Whether a page's own spelling of where an event is ("Judson Meeting Room",
 * "Caveat NYC", "34 W 37th St") is the venue that was scanned. A street
 * address, a variant of the name, or a room inside it is; a different named
 * place ("Hex House" on Wavefield's page, for a field trip) isn't.
 */
export function isScannedVenue(extracted: string, scanned: string): boolean {
  const e = withoutAddress(extracted.trim());
  if (!e || /^\d/.test(e)) return true;
  if (sameWords(e, scanned)) return true;
  const words = new Set(wordsOf(e));
  return distinctiveWords(scanned).some((w) => words.has(w));
}

/** The scanned venue an event belongs to, given the venue whose page it came from. */
export function venueOfSource(extracted: string, source: string | null | undefined): Venue | null {
  if (!source) return null;
  const v = VENUES.find((x) => x.name === source);
  return v && isScannedVenue(extracted, v.name) ? v : null;
}

/** For stored events: the one scanned venue this name is a spelling of, if exactly one. */
export function scannedVenueNamed(name: string): Venue | null {
  if (!name || /^\d/.test(name.trim())) return null;
  // Its own name, or the name its location line goes by, before any looser
  // match ("Lincoln Center (Summer for the City)" is Lincoln Center's, not
  // Film at Lincoln Center's).
  const bare0 = (s: string): string => squash(s.replace(/\([^)]*\)/g, ""));
  const own = VENUES.filter((v) => bare0(v.name) === bare0(name) || bare0(v.whereTemplate.split(",")[0]!) === bare0(name));
  if (own.length === 1) return own[0]!;
  const bare = (s: string): string => squash(s.replace(/\([^)]*\)/g, ""));
  const se = bare(withoutAddress(name));
  const exact = VENUES.filter((v) => bare(v.name) === se);
  if (exact.length === 1) return exact[0]!;
  // No website to go on, so only the same words, not one shared word.
  const hits = VENUES.filter((v) => sameWords(withoutAddress(name), v.name));
  return hits.length === 1 ? hits[0]! : null;
}

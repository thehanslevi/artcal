import type { CalEvent } from "../../src/types.ts";
import { hostOf } from "../../src/lib/host.ts";
import { VENUES } from "./venues.ts";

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
      if (!h) continue;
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

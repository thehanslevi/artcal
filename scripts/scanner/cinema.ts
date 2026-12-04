import type { CalEvent } from "../../src/types.ts";
import { hostOf } from "../../src/lib/host.ts";

/**
 * Film, the same way for every cinema (H.R.L., 2026-12-04): special
 * screenings only. Metrograph and the Museum of the Moving Image list every
 * showtime, Anthology and Film at Lincoln Center list series, IFC wasn't
 * scanned at all, so film on the calendar measured whose site was easiest to
 * read. Now a cinema's screening is on the calendar only when it's an event:
 * a guest or Q&A, a premiere, a live score, a launch, a festival, a one-night
 * program.
 *
 * Places whose every program is already a one-night event (a microcinema's
 * curated show, a filmmakers' co-op screening) are left whole.
 */
const CINEMAS: { name: string; hosts: string[]; names: RegExp; filmOnly?: boolean }[] = [
  { name: "Metrograph", hosts: ["metrograph.com", "t.metrograph.com"], names: /\bmetrograph\b/i },
  { name: "Film Forum", hosts: ["filmforum.org"], names: /\bfilm forum\b/i },
  { name: "IFC Center", hosts: ["ifccenter.com"], names: /\bifc center\b/i },
  { name: "Film at Lincoln Center", hosts: ["filmlinc.org"], names: /\bfilm at lincoln center\b|\bwalter reade\b|\belinor bunin munroe\b/i },
  { name: "Museum of the Moving Image", hosts: ["movingimage.org", "movingimage.us"], names: /\bmuseum of the moving image\b|\bmomi\b/i, filmOnly: true },
  { name: "Nitehawk Cinema", hosts: ["nitehawkcinema.com"], names: /\bnitehawk\b/i },
  { name: "Anthology Film Archives", hosts: ["anthologyfilmarchives.org"], names: /\banthology film archives\b/i },
  { name: "Spectacle Theater", hosts: ["spectacletheater.com"], names: /\bspectacle\b/i },
  { name: "BAM", hosts: ["bam.org"], names: /\bbam rose cinemas?\b/i, filmOnly: true },
];

/** Every program is a one-off event already: left whole. */
export const EVENT_CINEMAS = [
  "Light Industry",
  // Mostly single-night community programs; a run (5 showtimes of one film)
  // still lands as one entry, since the scan folds runs into opening night.
  "Maysles Documentary Center",
  "UnionDocs",
  "Mono No Aware",
  "Film-Makers' Cooperative",
  "Millennium Film Workshop",
  "e-flux Screening Room",
];

const SPECIAL_RE =
  /\b(q\s*(&|and|\+)\s*a|in[- ]person|introduced by|intro(duction)? by|with (the )?(director|filmmakers?|artists?|writers?|actors?|cast|composer|curators?|guests?)|in conversation|conversation with|discussion|panel|talk ?back|(world |us |u\.s\. |ny |new york |nyc )?premiere|opening night|closing night|one night only|special (screening|event|presentation)|sneak (preview|peek)|(preview|advance) screening|live (score|music|accompaniment|soundtrack|narration|performance|cinema)|launch|book signing|anniversary|tribute|festival|marathon|film comment live|lecture|members?['’]? (screening|night))\b/i;

/** Which cinema (by its own site or its name) an event is at, if any. */
export function cinemaOf(e: Pick<CalEvent, "url" | "venue" | "where" | "category">): string | null {
  const host = hostOf(e.url);
  for (const c of CINEMAS) {
    if (c.filmOnly && e.category !== "film") continue;
    if ((host && c.hosts.includes(host)) || c.names.test(e.venue ?? "") || c.names.test(e.where ?? "")) return c.name;
  }
  return null;
}

/** A guest, a Q&A, a premiere, a live score: what makes a screening an event. */
export function isSpecialScreening(e: Pick<CalEvent, "event" | "note">): boolean {
  if (SPECIAL_RE.test(e.event)) return true;
  const note = e.note ?? "";
  return SPECIAL_RE.test(note) || /^with\s+\S/i.test(note.trim());
}

/** A cinema's ordinary showtime: off the calendar. */
export function regularScreening(e: Pick<CalEvent, "url" | "venue" | "where" | "category" | "event" | "note" | "mode">): string | null {
  if (e.mode !== "witness") return null;
  const cinema = cinemaOf(e);
  if (!cinema || isSpecialScreening(e)) return null;
  return `${cinema}: special screenings only (a guest, Q&A, premiere, live score or one-night program)`;
}

import type { CalEvent } from "../../src/types.ts";
import { hostOf } from "../../src/lib/host.ts";

/**
 * Venues H.R.L. doesn't want events from. Matched by the event's link (the
 * venue's own site) or its venue name, so a newsletter can't bring them back
 * either. Taking a venue off the calendar doesn't take it out of the
 * Directory or Spaces.
 */
export const OFF_CALENDAR: { name: string; hosts: string[]; names: RegExp; why: string }[] = [
  {
    name: "Brooklyn Shoe Space",
    hosts: ["brooklynshoespace.com"],
    names: /\bbrooklyn shoe space\b/i,
    why: "Off the event calendar (2026-11-30): its repeating shoe classes were the largest source of things to make. Still in the Directory.",
  },
  {
    name: "UrbanGlass",
    hosts: ["urbanglass.org"],
    names: /\burban ?glass\b/i,
    why: "Off the event calendar at H.R.L.'s request (2026-12-03). Still in the Directory.",
  },
  {
    name: "Brooklyn Clay Industries",
    hosts: ["brooklynclayindustries.com"],
    names: /\bbrooklyn clay industries\b|\bbci studio\b/i,
    why: "Off the event calendar at H.R.L.'s request (2026-12-03). Still in the Directory.",
  },
];

/** Why this event's venue is off the calendar, or null. */
export function offCalendar(e: Pick<CalEvent, "url" | "venue" | "where">): string | null {
  const host = hostOf(e.url);
  for (const v of OFF_CALENDAR) {
    if (host && v.hosts.includes(host)) return v.why;
    if (v.names.test(e.venue ?? "") || v.names.test(e.where ?? "")) return v.why;
  }
  return null;
}


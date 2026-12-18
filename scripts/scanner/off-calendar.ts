import type { CalEvent } from "../../src/types.ts";
import { hostOf } from "../../src/lib/host.ts";

/**
 * Venues H.R.L. doesn't want events from. Matched by the event's link (the
 * venue's own site) or its venue name, so a newsletter can't bring them back
 * either. Taking a venue off the calendar doesn't take it out of the
 * Directory or Spaces.
 */
const CRAFT_WHY =
  "Off the event calendar at H.R.L.'s request (2026-12-03): no pottery, jewelry or shoemaking classes. Still in the Directory.";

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
  {
    name: "Brooklyn Metal Works",
    hosts: ["bkmetalworks.com"],
    names: /\bbrooklyn metal ?works\b|\bbkmw\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "Myrtle’s Clayhouse",
    hosts: ["myrtlesclayhouse.com"],
    names: /\bmyrtle[’']?s clayhouse\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "Bushwick Ceramics",
    hosts: ["bushwickceramics.com"],
    names: /\bbushwick ceramics\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "BrickHouse Ceramic Art Center",
    hosts: ["brickhouseny.com"],
    names: /\bbrickhouse ceramic/i,
    why: CRAFT_WHY,
  },
  {
    name: "The Potter’s Wheel",
    hosts: ["potterswheelny.com"],
    names: /\bpotter[’']?s wheel\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "Clayworks on Columbia",
    hosts: ["clayworksoncolumbia.org"],
    names: /\bclayworks on columbia\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "Uptown Clay",
    hosts: ["uptown-clay.com"],
    names: /\buptown clay\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "Mugi Pottery",
    hosts: ["mugipottery.com"],
    names: /\bmugi pottery\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "BKLYN CLAY",
    hosts: ["bklynclay.com"],
    names: /\bbklyn clay\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "Choplet Ceramic Studio",
    hosts: ["choplet.com"],
    names: /\bchoplet\b/i,
    why: CRAFT_WHY,
  },
  {
    name: "Scratch Ceramics",
    hosts: ["scratchceramics.com"],
    names: /\bscratch ceramics\b/i,
    why: CRAFT_WHY,
  },
  {
    // A ceramics studio with kids' after-school classes; its "8 Week Winter
    // Session" and "Adult Class Session" titles never say clay (2026-12-18).
    name: "Artshack Brooklyn",
    hosts: ["artshackbrooklyn.org"],
    names: /\bartshack\b/i,
    why: CRAFT_WHY,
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


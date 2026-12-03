import type { CalEvent } from "../types";
import { parseEventDate } from "./dates";

/**
 * Within each day, things to make come before things to see; each group keeps
 * its time order. A day with a dozen screenings and two classes used to bury
 * the classes, and ArtCal is a making-first calendar. Days stay in order.
 */
export function classesFirstEachDay(events: CalEvent[]): CalEvent[] {
  const day = (e: CalEvent) => parseEventDate(e.date)?.getTime() ?? 0;
  return events
    .map((e, i) => ({ e, i }))
    .sort(
      (a, b) =>
        day(a.e) - day(b.e) ||
        (a.e.mode === b.e.mode ? 0 : a.e.mode === "make" ? -1 : 1) ||
        a.i - b.i,
    )
    .map((x) => x.e);
}

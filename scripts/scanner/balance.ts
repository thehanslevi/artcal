import type { CalEvent } from "../../src/types";
import { parseEventDate } from "../../src/lib/dates";
import { balanceKey } from "./venue-identity.ts";

/**
 * How much of the calendar one venue may take.
 *
 * The old rule capped witness events at 8 per venue per *scan*, and never
 * capped classes. Scans run weekly, so the cap compounded: by Nov 2026 two
 * bars (Wonderville, DADA) were a third of everything to see, and one shoe
 * studio's repeating classes were the largest single source of things to make.
 *
 * These caps count what's already on the calendar, so they hold over time:
 *   - a venue gets at most WITNESS_PER_WEEK shows and MAKE_PER_WEEK classes in
 *     any Monday–Sunday week;
 *   - the same class at the same venue shows once per REPEAT_DAYS (the next
 *     "Introduction to Shoe Making", not all four).
 * Earliest dates win.
 */
// Off for now (2026-12-03, H.R.L.): the calendar itself folds a venue's extra
// events each week (src/lib/fold.ts) instead of the scanner dropping them.
// Set a number here to cap again.
export const WITNESS_PER_WEEK = Number.POSITIVE_INFINITY;
export const MAKE_PER_WEEK = Number.POSITIVE_INFINITY;
export const REPEAT_DAYS = 28;

export interface Caps {
  witnessPerWeek: number;
  makePerWeek: number;
}
const DEFAULT_CAPS: Caps = { witnessPerWeek: WITNESS_PER_WEEK, makePerWeek: MAKE_PER_WEEK };

const DAY_MS = 24 * 60 * 60 * 1000;

// Counted by the venue an event comes from (see venue-identity.ts), so one
// place spelled three ways is still one venue to the caps.
function venueKey(e: CalEvent): string {
  return balanceKey(e);
}

function titleKey(e: CalEvent): string {
  return e.event
    .toLowerCase()
    .replace(/\b(private class|session|part|week|day)\s*\d+\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mondayOf(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
}

export class Balancer {
  constructor(private caps: Caps = DEFAULT_CAPS) {}
  private perWeek = new Map<string, number>();
  private lastSeen = new Map<string, number[]>();

  /** Record an event already on the calendar, without judging it. */
  count(e: CalEvent): void {
    const d = parseEventDate(e.date);
    if (!d) return;
    const wk = `${venueKey(e)}|${e.mode}|${mondayOf(d)}`;
    this.perWeek.set(wk, (this.perWeek.get(wk) ?? 0) + 1);
    if (e.mode === "make") {
      const rk = `${venueKey(e)}|${titleKey(e)}`;
      const arr = this.lastSeen.get(rk) ?? [];
      arr.push(d.getTime());
      this.lastSeen.set(rk, arr);
    }
  }

  /** Why this event would be one too many, or null if it fits. */
  over(e: CalEvent): string | null {
    const d = parseEventDate(e.date);
    if (!d) return null;
    const cap = e.mode === "make" ? this.caps.makePerWeek : this.caps.witnessPerWeek;
    const wk = `${venueKey(e)}|${e.mode}|${mondayOf(d)}`;
    if ((this.perWeek.get(wk) ?? 0) >= cap) {
      return `venue already has ${cap} ${e.mode === "make" ? "classes" : "shows"} that week`;
    }
    if (e.mode === "make") {
      const seen = this.lastSeen.get(`${venueKey(e)}|${titleKey(e)}`) ?? [];
      if (seen.some((t) => Math.abs(t - d.getTime()) < REPEAT_DAYS * DAY_MS)) {
        return `same class at this venue within ${REPEAT_DAYS} days`;
      }
    }
    return null;
  }

  /** Count it if it fits; return the reason if it doesn't. */
  admit(e: CalEvent): string | null {
    const why = this.over(e);
    if (!why) this.count(e);
    return why;
  }
}

/**
 * Apply the caps to everything from `from` on, earliest first. Past events are
 * history and stay as they are.
 */
export function balanceUpcoming(
  events: CalEvent[],
  from: Date,
  caps: Caps = DEFAULT_CAPS,
): { kept: CalEvent[]; dropped: { event: CalEvent; why: string }[] } {
  const b = new Balancer(caps);
  const kept: CalEvent[] = [];
  const dropped: { event: CalEvent; why: string }[] = [];
  const dated = events
    .map((e) => ({ e, d: parseEventDate(e.date) }))
    .sort((x, y) => (x.d?.getTime() ?? 0) - (y.d?.getTime() ?? 0) || (x.e.start ?? "99").localeCompare(y.e.start ?? "99"));
  for (const { e, d } of dated) {
    if (!d || d < from) {
      kept.push(e);
      continue;
    }
    const why = b.admit(e);
    if (why) dropped.push({ event: e, why });
    else kept.push(e);
  }
  return { kept, dropped };
}

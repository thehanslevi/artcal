import type { CalEvent } from "../types";

const MONTHS: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/**
 * events.json began in 2026 and stores dates as "Jul 5", with no year. A date
 * in any other year carries it: "Jan 23 2027". Everything without one is 2026.
 */
export const BASE_YEAR = 2026;
const YEAR = BASE_YEAR;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function today(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function parseEventDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const m = MONTHS[parts[0] ?? ""];
  const d = Number(parts[1]);
  if (m === undefined || Number.isNaN(d)) return null;
  const y = parts[2] === undefined ? YEAR : Number(parts[2]);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return null;
  return new Date(y, m, d);
}

/** How events.json writes a day: "Jul 5" in 2026, "Jan 23 2027" otherwise. */
export function formatEventDate(y: number, monthIndex: number, day: number): string {
  const mon = MONTH_ABBR_LIST[monthIndex] ?? "";
  return y === YEAR ? `${mon} ${day}` : `${mon} ${day} ${y}`;
}

/**
 * A date read off a page without its year ("Jan 23") means its next
 * occurrence: this year's, unless that passed long enough ago that the page
 * must mean next year's. One that passed within the last four months is a
 * past listing still on the page: "Dec 9" read on Dec 10 is yesterday, not
 * next December (Dec 2026: a run of past shows landed in Dec 2027).
 * A date that already names its year is left alone.
 */
const RECENT_PAST_DAYS = 120;

export function resolveUpcomingDate(dateStr: string, from: Date): string | null {
  const parts = dateStr.trim().split(/\s+/);
  const m = MONTHS[parts[0] ?? ""];
  const d = Number(parts[1]);
  if (m === undefined || !Number.isInteger(d) || d < 1 || d > 31) return null;
  if (parts[2] !== undefined) {
    const named = parseEventDate(dateStr);
    // "Dec 19 2026" is stored as "Dec 19": one spelling per day.
    return named ? formatEventDate(named.getFullYear(), named.getMonth(), named.getDate()) : null;
  }
  let y = from.getFullYear();
  const startOfFrom = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const graceStart = new Date(startOfFrom.getTime() - RECENT_PAST_DAYS * MS_PER_DAY);
  if (new Date(y, m, d) < graceStart) y += 1;
  return formatEventDate(y, m, d);
}

const MONTH_ABBR_LIST = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

export function daysUntil(target: Date, from: Date = today()): number {
  return daysBetween(from, target);
}

export function isPast(target: Date, from: Date = today()): boolean {
  return daysUntil(target, from) < 0;
}

/**
 * The upcoming Saturday and Sunday. On a weekday, the next weekend; during a
 * weekend, the current one (so "this weekend" stays meaningful through Sunday).
 */
export function upcomingWeekend(from: Date = today()): { sat: Date; sun: Date } {
  const dow = from.getDay(); // 0 Sun … 6 Sat
  const toSat = dow === 0 ? -1 : 6 - dow; // Sunday belongs to the weekend just ending
  const sat = new Date(from.getFullYear(), from.getMonth(), from.getDate() + toSat);
  const sun = new Date(sat.getFullYear(), sat.getMonth(), sat.getDate() + 1);
  return { sat, sun };
}

export function isThisWeekend(target: Date, from: Date = today()): boolean {
  const { sat, sun } = upcomingWeekend(from);
  const t = target.getTime();
  return t === sat.getTime() || t === sun.getTime();
}

// Words, not "2d" or "3mo": the chip is set in capitals, and "IN 2D" read as
// "2D".
export function formatDaysUntil(days: number): string {
  if (days < 0) {
    const abs = Math.abs(days);
    if (abs === 1) return "yesterday";
    if (abs < 7) return `${abs} days ago`;
    if (abs < 30) return `${count(Math.round(abs / 7), "week")} ago`;
    return "past";
  }
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return `in ${days} days`;
  if (days < 30) return `in ${count(Math.round(days / 7), "week")}`;
  return `in ${count(Math.round(days / 30), "month")}`;
}

function count(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

// Venue calendars store a listing with no time, or an all-day one, as T00:00
// (The Events Calendar writes 00:00:00 to 23:59:59), and the site printed
// "12am" on a Saturday workshop that starts at 9. A real midnight start says
// so in its title or note.
const SAYS_MIDNIGHT = /\bmidnight\b|\blate[\s-]?night\b|\b12(?::00)?\s?a\.?m\b/i;

export function saysMidnight(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => typeof t === "string" && SAYS_MIDNIGHT.test(t));
}

/**
 * The times a scraped listing keeps. "00:00" that nothing calls midnight is a
 * date-only or all-day listing: no start, and so no end. validate-events.ts
 * holds events.json to the same rule.
 */
export function listingTimes(
  start: string | null,
  end: string | null,
  title: string,
): { start: string | null; end: string | null } {
  if (start === "00:00" && !saysMidnight(title)) return { start: null, end: null };
  return { start, end };
}

// A week label like "Jul 6–12" or "Aug 24–30" or "Aug 10–23" or spans month
// like "Jul 27–Aug 2". Outside 2026 it ends in its year: "Jan 4–10 2027"; a
// week that crosses New Year names the year it ends in: "Dec 28–Jan 3 2027".
export function parseWeekRange(
  label: string,
): { start: Date; end: Date } | null {
  const cleaned = label.replace("–", "-").replace("—", "-");
  const m = cleaned.match(/^(\w{3})\s+(\d+)-(?:(\w{3})\s+)?(\d+)(?:\s+(\d{4}))?$/);
  if (!m) return null;
  const [, m1, d1, m2, d2, yy] = m;
  const startMonth = MONTHS[m1 ?? ""];
  const endMonth = m2 ? MONTHS[m2 ?? ""] : startMonth;
  if (startMonth === undefined || endMonth === undefined) return null;
  const endYear = yy ? Number(yy) : YEAR;
  const startYear = startMonth > endMonth ? endYear - 1 : endYear;
  return {
    start: new Date(startYear, startMonth, Number(d1)),
    end: new Date(endYear, endMonth, Number(d2)),
  };
}

/** The label parseWeekRange reads back. */
export function formatWeekRange(start: Date, end: Date): string {
  const a = MONTH_ABBR_LIST[start.getMonth()];
  const b = MONTH_ABBR_LIST[end.getMonth()];
  const span = a === b
    ? `${a} ${start.getDate()}–${end.getDate()}`
    : `${a} ${start.getDate()}–${b} ${end.getDate()}`;
  return end.getFullYear() === YEAR ? span : `${span} ${end.getFullYear()}`;
}

export function isCurrentWeek(
  range: { start: Date; end: Date },
  from: Date = today(),
): boolean {
  return from >= range.start && from <= range.end;
}

export function isPastWeek(
  range: { start: Date; end: Date },
  from: Date = today(),
): boolean {
  return range.end < from;
}

const MONTH_ABBR = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface DerivedWeek {
  label: string;
  start: Date;
  end: Date;
  events: CalEvent[];
}

/** Monday that starts the week containing d. */
function weekStartOf(d: Date): Date {
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - ((d.getDay() + 6) % 7),
  );
}

function formatWeekLabel(start: Date, end: Date): string {
  const a = MONTH_ABBR[start.getMonth()];
  const b = MONTH_ABBR[end.getMonth()];
  return a === b
    ? `${a} ${start.getDate()}–${end.getDate()}`
    : `${a} ${start.getDate()}–${b} ${end.getDate()}`;
}

// The week buckets in events.json are hand/scanner-made and can overlap or
// misfile events, so derive clean Monday-start weeks from event dates.
// Day names are recomputed from the date; events sort by date then time.
export function groupEventsIntoWeeks(events: CalEvent[]): DerivedWeek[] {
  const dated = events
    .map((e) => ({ e, d: parseEventDate(e.date) }))
    .filter((x): x is { e: CalEvent; d: Date } => x.d !== null)
    .sort(
      (a, b) =>
        a.d.getTime() - b.d.getTime() ||
        (a.e.start ?? "99:99").localeCompare(b.e.start ?? "99:99"),
    );
  const weeks = new Map<number, DerivedWeek>();
  for (const { e, d } of dated) {
    const start = weekStartOf(d);
    const key = start.getTime();
    let week = weeks.get(key);
    if (!week) {
      const end = new Date(
        start.getFullYear(),
        start.getMonth(),
        start.getDate() + 6,
      );
      week = { label: formatWeekLabel(start, end), start, end, events: [] };
      weeks.set(key, week);
    }
    week.events.push({ ...e, day: DAY_ABBR[d.getDay()] ?? e.day });
  }
  return Array.from(weeks.values()).sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  );
}

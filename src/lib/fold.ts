import type { CalEvent } from "../types";

/**
 * How many of one venue's events a week shows before the rest fold away.
 *
 * The calendar used to show every event a venue listed, so a studio with a
 * class every night or a bar with a band every night filled the week and
 * pushed everything else down. Nothing is cut: past this many, a venue's
 * events that week fold into one line ("+4 more at NYC Resistor") that
 * opens in place. Every venue gets the same room, whatever it lists.
 */
export const SHOWN_PER_VENUE = 2;

export type FoldItem =
  | { kind: "event"; event: CalEvent }
  | { kind: "more"; venue: string; key: string; hidden: number; open: boolean };

/** One venue, however its name is spelled ("The Tank" / "Tank"). */
export function venueKeyOf(e: CalEvent): string {
  const name = e.venue || e.where.split(",")[0] || "";
  return name.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
}

/**
 * The week's list with each venue's extra events folded. `events` arrive in
 * the order they're shown (by date, then time); that order is kept. A venue's
 * fold line sits right after the last event it shows. `keep` marks events
 * never folded (a person's picks), and they don't use up the venue's room.
 * `open` holds the venues whose fold is open: all their events show, and the
 * line stays to close it again.
 */
export function foldByVenue(
  events: CalEvent[],
  opts: { open: ReadonlySet<string>; keep?: (e: CalEvent) => boolean; perVenue?: number },
): FoldItem[] {
  const per = opts.perVenue ?? SHOWN_PER_VENUE;
  const total = new Map<string, number>();
  for (const e of events) {
    if (opts.keep?.(e)) continue;
    const k = venueKeyOf(e);
    total.set(k, (total.get(k) ?? 0) + 1);
  }
  const shown = new Map<string, number>();
  const out: FoldItem[] = [];
  const lineAfter = new Map<string, number>(); // venue -> index in `out` of its last shown event
  for (const e of events) {
    const k = venueKeyOf(e);
    const folding = !opts.keep?.(e) && k !== "" && (total.get(k) ?? 0) > per;
    if (!folding) {
      out.push({ kind: "event", event: e });
      continue;
    }
    const n = shown.get(k) ?? 0;
    if (opts.open.has(k) || n < per) {
      out.push({ kind: "event", event: e });
      shown.set(k, n + 1);
      lineAfter.set(k, out.length - 1);
    }
  }
  // Insert each fold line after its venue's last shown event, back to front
  // so earlier indexes stay valid.
  const lines = [...lineAfter.entries()].sort((a, b) => b[1] - a[1]);
  for (const [k, at] of lines) {
    const sample = events.find((e) => venueKeyOf(e) === k)!;
    out.splice(at + 1, 0, {
      kind: "more",
      venue: sample.venue || sample.where.split(",")[0] || "",
      key: k,
      hidden: (total.get(k) ?? 0) - per,
      open: opts.open.has(k),
    });
  }
  return out;
}

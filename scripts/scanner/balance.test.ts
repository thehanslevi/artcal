import assert from "node:assert/strict";
import { test } from "node:test";
import type { CalEvent } from "../../src/types.ts";
import { balanceUpcoming } from "./balance.ts";

function ev(date: string, event: string, venue: string, mode: "make" | "witness"): CalEvent {
  return {
    day: "", date, event, where: venue, venue, cost: "TBD",
    category: mode === "make" ? "making" : "sound", flag: null, mode,
    start: null, end: null, note: null, url: null,
  } as unknown as CalEvent;
}

const today = new Date(2026, 10, 30);

test("one venue gets at most two shows a week; the earliest stay", () => {
  const events = ["Dec 1", "Dec 2", "Dec 3", "Dec 4", "Dec 8"].map((d, i) => ev(d, `Show ${i}`, "Bar", "witness"));
  const { kept, dropped } = balanceUpcoming(events, today);
  assert.deepEqual(kept.map((e) => e.date), ["Dec 1", "Dec 2", "Dec 8"]);
  assert.equal(dropped.length, 2);
});

test("the same class at the same venue shows once in four weeks", () => {
  const events = [
    ev("Dec 7", "Introduction to Shoe Making", "Studio", "make"),
    ev("Dec 14", "Introduction to Shoe Making", "Studio", "make"),
    ev("Jan 11 2027", "Introduction to Shoe Making", "Studio", "make"),
    ev("Dec 9", "Card Holder Workshop", "Studio", "make"),
  ];
  const { kept } = balanceUpcoming(events, today);
  assert.deepEqual(kept.map((e) => e.date), ["Dec 7", "Dec 9", "Jan 11 2027"]);
});

test("past events are history and are never dropped", () => {
  const events = ["Nov 2", "Nov 3", "Nov 4", "Nov 5"].map((d, i) => ev(d, `Show ${i}`, "Bar", "witness"));
  assert.equal(balanceUpcoming(events, today).kept.length, 4);
});

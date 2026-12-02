import { test } from "node:test";
import assert from "node:assert/strict";
import type { CalEvent } from "../types";
import { foldByVenue } from "./fold";

const ev = (date: string, event: string, venue: string): CalEvent =>
  ({ day: "", date, event, where: venue, venue, cost: "TBD", category: "making", flag: null, mode: "make", start: null, end: null, note: null, url: null }) as unknown as CalEvent;

const week = [
  ev("Dec 7", "Laser Cutting", "NYC Resistor"),
  ev("Dec 7", "Drypoint", "Robert Blackburn"),
  ev("Dec 8", "Jewelry", "NYC Resistor"),
  ev("Dec 9", "Soldering", "NYC Resistor"),
  ev("Dec 10", "Wet Plate", "Penumbra"),
  ev("Dec 11", "Pinhole Camera", "NYC Resistor"),
];

const titles = (items: ReturnType<typeof foldByVenue>) =>
  items.map((i) => (i.kind === "event" ? i.event.event : `+${i.hidden} ${i.venue}${i.open ? " (open)" : ""}`));

test("a venue shows two events a week; the rest fold into one line after them", () => {
  assert.deepEqual(titles(foldByVenue(week, { open: new Set() })), [
    "Laser Cutting", "Drypoint", "Jewelry", "+2 NYC Resistor", "Wet Plate",
  ]);
});

test("an open fold shows every event in date order, and its line stays to close it", () => {
  assert.deepEqual(titles(foldByVenue(week, { open: new Set(["nycresistor"]) })), [
    "Laser Cutting", "Drypoint", "Jewelry", "Soldering", "Wet Plate", "Pinhole Camera", "+2 NYC Resistor (open)",
  ]);
});

test("a starred event is never folded and doesn't use up the venue's room", () => {
  const picked = new Set(["Pinhole Camera"]);
  assert.deepEqual(titles(foldByVenue(week, { open: new Set(), keep: (e) => picked.has(e.event) })), [
    "Laser Cutting", "Drypoint", "Jewelry", "+1 NYC Resistor", "Wet Plate", "Pinhole Camera",
  ]);
});

test("a venue with two or fewer events that week has no fold line", () => {
  assert.equal(foldByVenue(week.slice(0, 3), { open: new Set() }).every((i) => i.kind === "event"), true);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { CalEvent } from "../../src/types.ts";
import { eventProblems } from "./event-rules.ts";

const ev = (over: Partial<CalEvent>): CalEvent =>
  ({ day: "Mon", date: "Dec 7", event: "Open Performance", where: "Movement Research, Lower East Side", venue: "Movement Research", cost: "TBD", category: "dance", flag: null, mode: "witness", start: null, end: null, note: null, url: "https://movementresearch.org/", uid: "e_1", ...over }) as CalEvent;

test("the title that blocked a whole scan is caught one event at a time", () => {
  const bad = { ...ev({}), event: "Movement Research at the Judson Church - AoC" };
  assert.deepEqual(eventProblems(bad, new Set()), ['title repeats its venue "Movement Research"']);
  assert.deepEqual(eventProblems(ev({}), new Set()), []);
});

test("midnight with no word for it, markup, postal cruft and a bare link are problems", () => {
  const e = { ...ev({}), start: "00:00", event: "Open <b>Performance</b>", where: "Movement Research, NY 10002", url: "movementresearch.org" };
  const p = eventProblems(e, new Set()).join(" | ");
  for (const word of ["12am", "markup in event", "postal cruft", "bad url"]) assert.ok(p.includes(word), word);
});

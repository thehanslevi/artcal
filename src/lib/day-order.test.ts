import { test } from "node:test";
import assert from "node:assert/strict";
import type { CalEvent } from "../types";
import { classesFirstEachDay } from "./day-order";

const ev = (date: string, start: string, event: string, mode: "make" | "witness") =>
  ({ date, start, event, mode, day: "", where: "", cost: "TBD", category: "film", flag: null, end: null, note: null, url: null }) as unknown as CalEvent;

test("each day lists its classes first, then its shows, each in time order", () => {
  const week = [
    ev("Dec 7", "13:00", "Matinee", "witness"),
    ev("Dec 7", "18:00", "Wheel Class", "make"),
    ev("Dec 7", "19:00", "Screening", "witness"),
    ev("Dec 7", "20:00", "Drypoint", "make"),
    ev("Dec 8", "10:00", "Gallery Talk", "witness"),
    ev("Dec 8", "18:00", "Darkroom 101", "make"),
  ];
  assert.deepEqual(classesFirstEachDay(week).map((e) => e.event), [
    "Wheel Class", "Drypoint", "Matinee", "Screening", "Darkroom 101", "Gallery Talk",
  ]);
});

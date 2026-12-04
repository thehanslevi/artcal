// Temporary: real extraction + gates for the three film venues. Writes nothing.
import { readFileSync } from "node:fs";
import type { EventsData } from "../../src/types.ts";
import { extractFromVenue } from "../scanner/extract.ts";
import { closeBrowser } from "../scanner/fetchers.ts";
import { makeGateRunner } from "../scanner/gates.ts";
import { VENUES } from "../scanner/venues.ts";
const events = JSON.parse(readFileSync("src/data/events.json", "utf8")) as EventsData;
const today = new Date().toISOString().slice(0, 10);
const gate = makeGateRunner(events, today, new Date().getFullYear(), []);
for (const name of ["IFC Center", "Light Industry", "Maysles Documentary Center"]) {
  const v = VENUES.find((x) => x.name === name)!;
  console.log(`→ ${name} · ${v.url}`);
  const cands = await extractFromVenue(v, today);
  for (const c of cands) {
    const g = gate(c);
    console.log(`EV\t${name}\t${g.pass ? "PASS" : "FAIL " + g.reason}\t${c.event.date}\t${c.event.event}\t${c.event.note ?? ""}`);
  }
  console.log(`SUM\t${name}\t${cands.length} candidates (${cands[0]?.source ?? "none"})`);
}
await closeBrowser();

// Temporary: pull a few LLM-only venues through the real extractor + gates.
import { readFileSync } from "node:fs";
import type { EventsData } from "../../src/types.ts";
import { extractFromVenue } from "../scanner/extract.ts";
import { closeBrowser } from "../scanner/fetchers.ts";
import { makeGateRunner } from "../scanner/gates.ts";
import { activeProvider, isQuotaExhausted } from "../scanner/llm.ts";
import { VENUES } from "../scanner/venues.ts";

const pick = ["Gowanus Darkroom", "BAM", "Anthology Film Archives", "The Poetry Project", "Movement Research", "Lucky Risograph"];
const events = JSON.parse(readFileSync("src/data/events.json", "utf8")) as EventsData;
const today = new Date().toISOString().slice(0, 10);
const gate = makeGateRunner(events, today, new Date().getFullYear(), []);
for (const name of pick) {
  const v = VENUES.find((x) => x.name === name);
  if (!v) { console.log(`?? ${name} not in VENUES`); continue; }
  const cands = await extractFromVenue(v, today);
  const pass = cands.filter((c) => gate(c).pass);
  console.log(`== ${name}: ${cands.length} candidates (${cands[0]?.source ?? "none"}), ${pass.length} pass gates, provider=${activeProvider()}`);
  for (const c of pass.slice(0, 4)) console.log(`   ${c.event.date} · ${c.event.event} · ${c.event.mode}`);
}
console.log("quota exhausted:", isQuotaExhausted());
await closeBrowser();

// Temporary: rerun venues that read nothing, with the new extractor. Writes nothing.
import { readFileSync } from "node:fs";
import type { EventsData } from "../../src/types.ts";
import { extractFromVenue } from "../scanner/extract.ts";
import { closeBrowser } from "../scanner/fetchers.ts";
import { makeGateRunner } from "../scanner/gates.ts";
import { isQuotaExhausted } from "../scanner/llm.ts";
import { VENUES } from "../scanner/venues.ts";

const names = JSON.parse(readFileSync("scripts/tmp/empty-venues.json", "utf8")) as string[];
const events = JSON.parse(readFileSync("src/data/events.json", "utf8")) as EventsData;
const today = new Date().toISOString().slice(0, 10);
const gate = makeGateRunner(events, today, new Date().getFullYear(), []);
for (const name of names) {
  const v = VENUES.find((x) => x.name === name);
  if (!v) continue;
  console.log(`→ ${name} · ${v.url}`);
  let cands: Awaited<ReturnType<typeof extractFromVenue>> = [];
  try {
    cands = await extractFromVenue(v, today);
  } catch (e) {
    console.log(`RESULT\t${name}\tERROR\t${String(e).slice(0, 120)}`);
    continue;
  }
  const reasons: Record<string, number> = {};
  const passed: string[] = [];
  for (const c of cands) {
    const g = gate(c);
    if (g.pass) passed.push(`${c.event.date} ${c.event.event} (${c.event.mode})`);
    else reasons[g.reason ?? "?"] = (reasons[g.reason ?? "?"] ?? 0) + 1;
  }
  console.log(
    `RESULT\t${name}\t${cands.length}\t${passed.length}\t${cands[0]?.source ?? "none"}\t${JSON.stringify(reasons)}\t${passed.slice(0, 2).join(" | ")}`,
  );
}
console.log(`QUOTA_EXHAUSTED\t${isQuotaExhausted()}`);
await closeBrowser();

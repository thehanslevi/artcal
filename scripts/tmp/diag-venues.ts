// Temporary: describe what each still-empty venue's page shows. No LLM, writes nothing.
import { readFileSync } from "node:fs";
import { closeBrowser, fetchHtml } from "../scanner/fetchers.ts";
import { countDates, listingLinks, pageText } from "../scanner/page-text.ts";
import { VENUES } from "../scanner/venues.ts";

const names = JSON.parse(readFileSync("scripts/tmp/diag-venues.json", "utf8")) as string[];
const PLATFORM =
  /(acuityscheduling|eventbrite|sawyer|mindbody|bookeo|glofox|ticketleap|showclix|ovationtix|ludus|tix\.com|dice\.fm|seetickets|universe\.com|humanitix|luma|lu\.ma|calendly|wix|squarespace|webflow|shopify|tribe-events|google\.com\/calendar|calendar\.google|withjoy|punchpass|momence|arketa|vagaro|classpass|wellnessliving|marianatek|simplybook|setmore|square\.site|eventcreate|tockify|elfsight|timely|boomte|events\.time\.ly|ai1ec|spektrix|tessitura|audienceview|patron|vendini|thundertix|brownpapertickets|ticketspice|zeffy|givebutter|wordpress)/gi;

for (const name of names) {
  const v = VENUES.find((x) => x.name === name);
  if (!v) continue;
  for (const strategy of ["static", "playwright"] as const) {
    const html = await fetchHtml(v.url, strategy).catch((e) => `__ERR ${String(e).slice(0, 100)}`);
    if (!html || html.startsWith("__ERR")) {
      console.log(`DIAG\t${name}\t${strategy}\tFETCH-FAIL\t${html ?? "null"}`);
      continue;
    }
    const text = pageText(html, v.url);
    const iframes = [...html.matchAll(/<iframe[^>]+src=["']([^"']+)/gi)].map((m) => m[1]).slice(0, 4);
    const platforms = [...new Set((html.match(PLATFORM) ?? []).map((p) => p.toLowerCase()))].slice(0, 8);
    const ics = [...html.matchAll(/href=["']([^"']+\.ics[^"']*|webcal:[^"']+|[^"']*ical[^"']*)["']/gi)].map((m) => m[1]).slice(0, 2);
    const links = [...html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
      .map((m) => `${m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 30)}=${m[1]}`)
      .filter((l) => /calendar|event|class|workshop|course|schedule|program|show|season|book|register|ticket/i.test(l))
      .slice(0, 8);
    const dated = text.split("\n").filter((l) => countDates(l) > 0).slice(0, 3).map((l) => l.slice(0, 100));
    console.log(
      `DIAG\t${name}\t${strategy}\tlen=${text.length}\tdates=${countDates(text)}\tlisting=${listingLinks(html, v.url).slice(0, 3).join(" ")}\tiframes=${iframes.join(" ")}\tplatforms=${platforms.join(",")}\tics=${ics.join(" ")}\tlinks=${links.join(" ; ")}\tdated=${dated.join(" / ")}\tstart=${text.slice(0, 160).replace(/\s+/g, " ")}`,
    );
  }
}
await closeBrowser();

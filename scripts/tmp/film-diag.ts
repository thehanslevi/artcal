// Temporary: what IFC, Light Industry and Maysles publish. Writes nothing.
import { closeBrowser, fetchHtml } from "../scanner/fetchers.ts";
import { countDates, pageText } from "../scanner/page-text.ts";

const pages: [string, "static" | "playwright"][] = [
  ["https://www.ifccenter.com/", "static"],
  ["https://lightindustry.org/", "static"],
  ["https://lightindustry.org/", "playwright"],
  ["https://lightindustry.org/calendar/", "static"],
  ["https://lightindustry.org/calendar/", "playwright"],
  ["https://buttondown.com/lightindustry/archive/", "static"],
  ["https://maysles.org/", "static"],
];
for (const [url, how] of pages) {
  const html = await fetchHtml(url, how).catch(() => null);
  if (!html) { console.log(`PAGE\t${url}\t${how}\tFAILED`); continue; }
  const text = pageText(html, url);
  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => `${m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)}=${m[1]}`)
    .filter((l) => /q ?& ?a|special|series|event|calendar|program|guest|in person|premiere|archive|newsletter/i.test(l))
    .slice(0, 25);
  console.log(`PAGE\t${url}\t${how}\tlen=${text.length}\tdates=${countDates(text)}`);
  console.log(`LINKS\t${links.join(" ; ")}`);
  console.log(`TEXT\t${text.replace(/\n/g, " / ").slice(0, 1500)}`);
}
// Maysles: event detail pages' JSON-LD descriptions
const home = await fetchHtml("https://maysles.org/", "static");
const detail = [...new Set([...(home ?? "").matchAll(/href=["'](https:\/\/maysles\.org\/[^"'#?]+)["']/g)].map((m) => m[1]!))].filter((u) => /event|screen|film|program/i.test(u)).slice(0, 6);
for (const u of detail) {
  const h = await fetchHtml(u, "static").catch(() => null);
  const ld = [...(h ?? "").matchAll(/<script[^>]+ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!).join(" ");
  const desc = (ld.match(/"description"\s*:\s*"([^"]{0,400})/) ?? [])[1] ?? "";
  const name = (ld.match(/"name"\s*:\s*"([^"]{0,120})/) ?? [])[1] ?? "";
  console.log(`MAYSLES\t${u}\tname=${name}\tdesc=${desc}`);
}
await closeBrowser();

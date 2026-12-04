// Temporary: Light Industry list contents; Maysles calendar structure. Writes nothing.
import { closeBrowser, fetchHtml } from "../scanner/fetchers.ts";
import { pageText } from "../scanner/page-text.ts";
import { extractYearHeadedList } from "../scanner/dated-list.ts";
import { VENUES } from "../scanner/venues.ts";
const li = VENUES.find((v) => v.name === "Light Industry")!;
const html = (await fetchHtml("https://lightindustry.org/calendar/", "static"))!;
const text = pageText(html, li.url);
const lines = text.split("\n");
console.log("LI years", lines.filter((l) => /^20\d\d$/.test(l.trim())).slice(0, 6).join(","));
const i2026 = lines.findIndex((l) => l.trim() === "2026");
console.log("LI 2026 block tail:", lines.slice(i2026, i2026 + 60).filter((l) => /^(january|february|march|april|may|june|july|august|september|october|november|december)\s/i.test(l.trim())).slice(-6).join(" | "));
console.log("LI all-time parsed:", extractYearHeadedList(text, li, "2008-01-01").length, "upcoming:", extractYearHeadedList(text, li, new Date().toISOString().slice(0, 10)).length);
for (const how of ["static", "playwright"] as const) {
  const h = (await fetchHtml("https://maysles.org/maysles-calendar", how)) ?? "";
  const cal = [...new Set([...h.matchAll(/href=["']([^"']*\/calendar\/[^"'#?]+)["']/g)].map((m) => m[1]))];
  console.log(`MAYSLES ${how} len=${h.length} squarespace=${/squarespace/i.test(h)} calendarLinks=${cal.length} sample=${cal.slice(0, 5).join(" ")} text=${pageText(h, "https://maysles.org/").slice(0, 400).replace(/\n/g, " / ")}`);
}
await closeBrowser();

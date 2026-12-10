// Temporary: the scanner's own fetch on sutrapro.com/modega, three times. Deleted after use.
import { fetchHtml, closeBrowser } from "../scanner/fetchers.ts";
import { pageText, countDates } from "../scanner/page-text.ts";
for (let i = 0; i < 3; i++) for (const u of ["https://sutrapro.com/modega", "https://www.momaps1.org/en/calendar"]) {
  const t0 = Date.now();
  const html = await fetchHtml(u, "playwright");
  const t = pageText(html ?? "", u);
  console.log(`RESULT ${u}: ${t.length} chars, ${countDates(t)} dates, ${Date.now() - t0}ms`);
}
await closeBrowser();
// rerun

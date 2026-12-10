// Temporary: why does sutrapro.com/modega render near-empty in the scanner? Deleted after use.
import { chromium } from "playwright";
import { fetchHtml, closeBrowser } from "../scanner/fetchers.ts";
import { pageText, countDates } from "../scanner/page-text.ts";
for (const u of ["https://sutrapro.com/modega", "https://www.sutrapro.com/modega"]) {
  const t0 = Date.now();
  const html = await fetchHtml(u, "playwright");
  const t = pageText(html ?? "", u);
  console.log(`scanner fetch ${u}: ${t.length} chars, ${countDates(t)} dates, ${Date.now() - t0}ms\n${t.slice(0, 300)}`);
}
await closeBrowser();
const b = await chromium.launch({ args: ["--no-sandbox"] });
for (const ua of ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"]) {
  const ctx = await b.newContext({ userAgent: ua, viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto("https://sutrapro.com/modega", { waitUntil: "domcontentloaded", timeout: 30000 });
  for (let i = 0; i < 20; i++) {
    const [inner, content] = await Promise.all([p.evaluate(() => document.body?.innerText.length ?? 0), p.content().then((h) => pageText(h, p.url()).length)]);
    console.log(`t=${i}s innerText=${inner} contentText=${content}`);
    if (i === 6) await p.mouse.wheel(0, 3000);
    await p.waitForTimeout(1000);
  }
  await ctx.close();
}
await b.close();

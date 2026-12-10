// Temporary: step through the scanner's playwright fetch on sutrapro.com/modega. Deleted after use.
import { chromium } from "playwright";
import { pageText } from "../scanner/page-text.ts";
const b = await chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const ctx = await b.newContext({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
const t0 = Date.now();
const log = async (step: string) => {
  const inner = await p.evaluate(() => document.body?.innerText.length ?? 0).catch(() => -1);
  const content = pageText(await p.content(), p.url()).length;
  console.log(`${String(Date.now() - t0).padStart(6)}ms ${step}: innerText=${inner} contentText=${content} url=${p.url()}`);
};
p.on("framenavigated", (f) => { if (f === p.mainFrame()) console.log(`  navigated -> ${f.url()}`); });
await p.goto("https://sutrapro.com/modega", { waitUntil: "domcontentloaded", timeout: 25000 });
await log("domcontentloaded");
await p.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => console.log("  networkidle timeout"));
await log("networkidle");
await p.waitForTimeout(1200);
await log("+1.2s");
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
await log("scrollTo bottom");
await p.waitForTimeout(1500);
await log("+1.5s");
for (let i = 0; i < 6; i++) { await p.waitForTimeout(1000); await log(`+${i + 1}s more`); }
await b.close();

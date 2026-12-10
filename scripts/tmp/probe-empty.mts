// Temporary: see where 10 empty venues keep their events. Deleted after use.
import { chromium } from "playwright";
const URLS = [
  "https://centerforfiction.org/writing-workshops/", "https://centerforfiction.org/events/", "https://centerforfiction.org/calendar/",
  "https://socratessculpturepark.org/public-programs/", "https://socratessculpturepark.org/calendar/", "https://socratessculpturepark.org/events/",
  "https://livecode.nyc/events.html", "https://livecode.nyc/",
  "https://www.fireensemble.com/events", "https://www.fireensemble.com/choir-form",
  "https://moversbodega.com/", "https://moversbodega.com/class", "https://www.sutrapro.com/modega",
  "https://www.rattlestick.org/", "https://www.rattlestick.org/25-26-artistic-programing",
  "https://www.moma.org/calendar/", "https://www.moma.org/calendar/events", "https://www.momaps1.org/en/programs", "https://www.momaps1.org/en/calendar",
  "https://www.performa-arts.org/calendar", "https://www.performa-arts.org/",
  "https://mobileprintpower.com/", "https://mobileprintpower.com/workshops/",
  "https://luckyrisograph.press", "https://luckyrisograph.press/workshops",
];
const DATE = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|jun(e)?|jul(y)?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/gi;
const REL = /event|calendar|workshop|class|program|ticket|book|schedule|course|register|whats-on|what-s-on/i;
const browser = await chromium.launch({ args: ["--no-sandbox"] });
for (const url of URLS) {
  const ctx = await browser.newContext({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const json: string[] = [];
  page.on("response", async (r) => {
    const ct = r.headers()["content-type"] ?? "";
    if (/json|calendar|ics/.test(ct) && !/google-analytics|gtm|facebook|hotjar|sentry|segment|clarity/.test(r.url())) json.push(`${r.status()} ${ct.split(";")[0]} ${r.url().slice(0, 200)}`);
  });
  let status = 0, err = "";
  try {
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    status = res?.status() ?? 0;
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 3000); await page.waitForTimeout(700); }
  } catch (e) { err = String(e).slice(0, 150); }
  const info = await page.evaluate(() => ({
    title: document.title,
    text: document.body?.innerText ?? "",
    links: [...document.querySelectorAll("a[href]")].map((a) => `${(a.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 50)} -> ${(a as HTMLAnchorElement).href}`),
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => (s.textContent ?? "").slice(0, 120)),
  })).catch(() => ({ title: "", text: "", links: [] as string[], ld: [] as string[] }));
  const frames = page.frames().map((f) => f.url()).filter((u) => u && u !== "about:blank" && u !== page.url());
  const dates = info.text.match(DATE) ?? [];
  console.log(`\n=================== ${url}\nfinal=${page.url()} status=${status} ${err}\ntitle=${info.title}\ntextLen=${info.text.length} dates=${dates.length} sample=${dates.slice(0, 12).join(" | ")}`);
  console.log("frames:", frames.slice(0, 8).join("\n        "));
  console.log("json:", json.slice(0, 10).join("\n      "));
  console.log("ld:", info.ld.slice(0, 3).join(" ## "));
  const rel = [...new Set(info.links.filter((l) => REL.test(l)))].slice(0, 30);
  console.log("links:\n  " + rel.join("\n  "));
  console.log("text:\n" + info.text.replace(/\n{2,}/g, "\n").slice(0, 1800));
  await ctx.close();
}
await browser.close();

import { decodeHtmlEntities } from "../../src/lib/entities.ts";

/**
 * What a model should read from a page: its visible text, with each link's
 * address kept beside its words ("Darkroom Basics [https://…/basics]").
 *
 * The scanner used to send the raw HTML cut at 14k characters. On most sites
 * that is the <head>, stylesheets, scripts and the menu, so the listings never
 * reached the model and venues came back empty with no error.
 */
export function pageText(html: string, baseUrl: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<head[\s\S]*?<\/head>/i, " ")
    .replace(/<(script|style|svg|noscript|iframe|template|canvas)\b[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const words = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!words) return " ";
    if (/^(#|mailto:|tel:|javascript:)/i.test(href)) return ` ${words} `;
    let abs = href;
    try {
      abs = new URL(decodeHtmlEntities(href), baseUrl).toString();
    } catch {
      /* keep as written */
    }
    return ` ${words} [${abs}] `;
  });
  s = s
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/header|\/time)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = decodeHtmlEntities(s);
  const lines = s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean);
  // Menus and footers repeat on long pages; keep each line once.
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of lines) {
    if (l.length < 120 && seen.has(l)) continue;
    seen.add(l);
    out.push(l);
  }
  return out.join("\n");
}

const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE_RE = new RegExp(
  [
    `\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`, // Dec 5, December 5th
    `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b`, // 5 Dec
    `\\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\.?,?\\s+\\d{1,2}/\\d{1,2}\\b`, // Sat 12/5
    `\\b20\\d\\d-\\d\\d-\\d\\d\\b`, // 2026-12-05
  ].join("|"),
  "gi",
);

/** How many dates a page's text names: none means there's nothing to read. */
export function countDates(text: string): number {
  return (text.match(DATE_RE) ?? []).length;
}

/** The part of a long page worth sending: from a little before its first date. */
export function excerptForModel(text: string, max: number): string {
  if (text.length <= max) return text;
  DATE_RE.lastIndex = 0;
  const first = text.search(DATE_RE);
  const start = first > 1500 ? first - 1500 : 0;
  return text.slice(start, start + max);
}

const LISTING_WORDS =
  /\b(calendar|events?|upcoming|what'?s[- ]on|shows?|performances?|programs?|programming|season|screenings?|classes|courses|workshops?|schedule|series|readings?|concerts?|tickets?)\b/i;

/**
 * Links on this site that look like its listings page ("Calendar", "/events",
 * "Classes & Workshops"), best first. Used when a venue's URL is its homepage.
 */
export function listingLinks(html: string, baseUrl: string): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const host = base.hostname.replace(/^www\./, "");
  const scored = new Map<string, number>();
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u: URL;
    try {
      u = new URL(decodeHtmlEntities(m[1]!), base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) continue;
    const path = u.pathname.replace(/\/$/, "");
    if (/\.(pdf|jpe?g|png|gif|zip|ics)$/i.test(path)) continue;
    const href = `${u.origin}${u.pathname}${u.search}`;
    if (href.replace(/\/$/, "") === `${base.origin}${base.pathname}${base.search}`.replace(/\/$/, "")) continue;
    const words = m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    let score = 0;
    if (LISTING_WORDS.test(words) && words.length < 40) score += 3;
    if (LISTING_WORDS.test(path.split("/").pop() ?? "")) score += 2;
    if (path.split("/").filter(Boolean).length <= 2) score += 1;
    if (/\b(past|archive|press|about|donate|support|jobs?|careers|rental|shop|store|gift|login|account|cart)\b/i.test(path + " " + words)) score -= 5;
    if (score >= 3) scored.set(href, Math.max(scored.get(href) ?? 0, score));
  }
  return [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h);
}

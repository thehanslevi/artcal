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
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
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
    `(?<![\\d.$/])(?:1[0-2]|0?[1-9])[./](?:3[01]|[12]\\d|0?[1-9])(?![\\d./%])`, // 11.25, 4/19
  ].join("|"),
  "gi",
);

/** Where each date in the text starts. */
export function anyDatePositions(text: string): number[] {
  return [...text.matchAll(DATE_RE)].map((m) => m.index ?? 0);
}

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

export const PLATFORM_HOST_RE =
  /(^|\.)(luma\.com|lu\.ma|sutrapro\.com|hisawyer\.com|fareharbor\.com|acuityscheduling\.com|eventbrite\.com|withfriends\.events|pools\.events|tockify\.com|meetup\.com|dice\.fm|momence\.com|punchpass\.com|partiful\.com|ma\.to)$/i;

const LISTING_WORDS =
  /\b(calendar|events?|upcoming|what'?s[- ]on|shows?|performances?|programs?|programming|season|screenings?|classes|courses|workshops?|schedule|series|readings?|concerts?|tickets?)\b/i;

/**
 * Links on this site that look like its listings page ("Calendar", "/events",
 * "Classes & Workshops"), best first. Used when a venue's URL is its homepage.
 */
// The organizer's part of a platform: /venue/klausgallery → /venue/klausgallery/…;
// /modega → /modega/…
function ownPlatformPath(path: string, basePath: string): boolean {
  const seg = basePath.split("/").filter(Boolean);
  const own = "/" + seg.slice(0, /^(venue|venues|org|organizer|o|u|user|host|c|calendar|p)$/i.test(seg[0] ?? "") ? 2 : 1).join("/");
  return own !== "/" && (path === own || path.startsWith(own + "/"));
}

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
    const h = u.hostname.replace(/^www\./, "");
    const sameSite = h === host || h.endsWith("." + host) || host.endsWith("." + h);
    // A studio's schedule is often on its booking platform (sutrapro.com/
    // modega, luma.com/…, fareharbor.com/embeds/…), not on its own site.
    // …but one event's page or a checkout there isn't a listing: an
    // Eventbrite event page shows other organizers' events beside it, and
    // Fire Ensemble's past concert links put a New Jersey lights tour and a
    // stranger's party on the calendar (Dec 10 2026).
    const platform = PLATFORM_HOST_RE.test(h) && !/\/(e|event|events\/\d+|checkout|tickets?|order)\/[^/]/i.test(u.pathname);
    if (!/^https?:$/.test(u.protocol) || !(sameSite || platform)) continue;
    // On a booking platform, only the organizer's own pages: Klaus's Mato
    // page links Mato's citywide "workshops" listing, which put a cookie
    // class and a tree lighting on the calendar (Dec 14 2026).
    if (PLATFORM_HOST_RE.test(h)) {
      if (PLATFORM_HOST_RE.test(host) && sameSite && !ownPlatformPath(u.pathname, base.pathname)) continue;
      if (/\/(discover|explore|browse|search|categor(y|ies)|cities|city|events\/[a-z-]+\/(anytime|today|tomorrow|this-week|weekend))\b/i.test(u.pathname)) continue;
    }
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
    if (platform && !/gift|donat|membership|login|signin/i.test(href + " " + words)) score += 3;
    if (score >= 3) scored.set(href, Math.max(scored.get(href) ?? 0, score));
  }
  return [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h);
}

/** Published calendar feeds a page links to: .ics files, webcal:, Google Calendar's ical export. */
export function feedLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    const raw = decodeHtmlEntities(m[1]!).trim();
    if (!/\.ics(\?|$)|^webcal:|google\.com\/calendar\/ical\/|\/ical\/?(\?|$)|[?&](ical|outlook-ical)=1/i.test(raw)) continue;
    try {
      out.add(new URL(raw.replace(/^webcal:/i, "https:"), baseUrl).toString());
    } catch {
      /* skip */
    }
  }
  return [...out].slice(0, 3);
}

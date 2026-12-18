import { decodeHtmlEntities } from "../../src/lib/entities.ts";
import type { CalEvent } from "../../src/types";
import { extractFromIcs } from "./extract-ics.ts";
import { extractJsonLdEvents } from "./extract-jsonld.ts";
import { extractPlatform } from "./extract-platform.ts";
import { fetchHtml, type FetchStrategy } from "./fetchers.ts";
import { countDates, excerptForModel, feedLinks, listingLinks, pageText } from "./page-text.ts";
import { storeListingHtml } from "./store-json.ts";
import { extractYearHeadedList } from "./dated-list.ts";
import { callLlm, hasLlm, isQuotaExhausted } from "./llm.ts";
import type { Venue } from "./venues";

const THIS_YEAR = new Date().getFullYear();

export { isQuotaExhausted } from "./llm.ts";

// Venues that spent an LLM call this run — scan-events.ts persists this so
// the limited quota rotates across venues on subsequent runs.
const llmAttempts: string[] = [];
export function getLlmAttempts(): string[] {
  return llmAttempts;
}

export interface Candidate {
  event: CalEvent;
  venue: Venue;
  sourceHtml: string;
  source: "json-ld" | "llm" | "ics";
}

const SYSTEM_PROMPT = `You extract dated cultural events from a web page's text into strict JSON. Links appear as [address] right after their words; use an event's own link for its url.

Rules:
- ONLY include events with a specific date in ${THIS_YEAR} or ${THIS_YEAR + 1} (year inferred from context).
- Date format: three-letter month + day + the year whenever the page states or clearly implies it, e.g. "Jul 26 2027", "Nov 4 2026". Leave the year off only when the page gives none. Never move a past date to next year.
- Day format: three-letter weekday matching the date (Mon/Tue/Wed/Thu/Fri/Sat/Sun).
- Times: 24-hour "HH:MM" strings, or null if not stated.
- Skip any event whose title/date you had to infer or guess. If in doubt, omit.
- Skip past events (before today's date).
- Return at most 30 events, prioritizing the earliest upcoming dates.
- Only public arts programming that this venue presents or hosts in New York City: performances, screenings, readings, exhibitions and openings, talks, and art or craft classes and workshops.
- Skip everything else a page lists: room rentals, holds and private bookings; religious services, prayer and meditation groups; recovery and support groups; dating, singles, networking events and parties; yoga, breathwork, sound baths and fitness; member, staff or working-group meetings, open houses, orientations and admissions events; markets and fundraising drives; children's and family programs; pottery and ceramics classes; and events in other cities (a booking platform's other organizers, "nearby" or "featured" events).
- The title is the event's name, never a date or weekday, and never only a person's name: a class listed by its teacher is "<class> with <teacher>", or "Class with <teacher>" when no class name is given.

Category (pick one, given the venue's usual focus):
- sound (concerts, experimental music, opera)
- dance (dance shows and classes)
- film (screenings, workshops, cinemas)
- tech (live-coding, generative visuals, AI, hardware)
- making (printmaking, book arts, woodworking, darkroom)
- theatre (theatre, performance, clown)
- literature (writing groups, readings, poetry, book talks)
- community (social practice, hospitality, contemplation)

Mode (pick one):
- make (participatory — class, workshop, hack session, community volunteer)
- witness (audience-only — show, screening, concert, reading)

Flag (pick one or null):
- "urgent" if the venue explicitly says "going fast" or "sold out soon"
- "priority" if the event is rare, milestone, world premiere, one-of-a-kind
- "decide" if the event is imminent and requires a decision
- null (default)

For each event: fill day, date, event title verbatim, where (fall back to venue's provided location if none in source), cost ("FREE" / "$X" / "$X-Y" / "TBD"), category, mode, start/end HH:MM or null, note (null unless it adds a plain fact the other fields don't show, e.g. "Runs Nov 12–14." or "With Evan Bellantone."; never the venue's blurb, a plot summary, exclamation marks, or words like rare, landmark, world premiere), url (canonical event URL or fall back to venue page).`;

export async function extractFromVenue(
  venue: Venue,
  todayISO: string,
): Promise<Candidate[]> {
  const found = await extractFromVenueRaw(venue, todayISO);
  if (!venue.allSpecial) return found;
  // A special-events page: say so on any listing that doesn't, so the cinema
  // rule (cinema.ts) keeps it wherever it's checked again.
  return found.map((c) =>
    c.event.note ? c : { ...c, event: { ...c.event, note: "Special screening." } },
  );
}

async function extractFromVenueRaw(
  venue: Venue,
  todayISO: string,
): Promise<Candidate[]> {
  // Published iCal feed: deterministic and quota-free — always first.
  if (venue.icsUrl) {
    try {
      const fromIcs = await extractFromIcs(venue, todayISO);
      if (fromIcs.length > 0) return fromIcs;
    } catch (err) {
      console.warn(
        `   ics fetch failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // Making venues are mostly JS-rendered studio sites, so default them to
  // playwright — the rendered DOM feeds the deterministic extractors
  // (JSON-LD / detail-crawl / platform parsers), no LLM/quota needed.
  const defaultStrategy: FetchStrategy =
    venue.defaultMode === "make" ? "playwright" : "static";
  const primary = await tryWithFallbacks(
    venue.url,
    venue.fetch ?? defaultStrategy,
    venue,
    todayISO,
    true,
  );
  if (primary.length > 0) return primary;

  // Fall back to alternate sources (donyc, BrooklynVegan, etc.)
  if (venue.altSources) {
    for (const alt of venue.altSources) {
      const results = await tryUrl(
        alt.url,
        alt.fetch ?? "static",
        venue,
        todayISO,
      );
      if (results.candidates.length > 0) return results.candidates;
    }
  }

  return [];
}

/**
 * A venue's page, and when it yields nothing, the two usual reasons why:
 *   - it's built by JavaScript, so a plain fetch sees no dates: render it;
 *   - it's the homepage, not the listings: follow its own "Calendar" /
 *     "Events" / "Classes" link (one hop, at most two links).
 * The model is only asked about pages that name dates, so these extra tries
 * cost nothing on pages with nothing to read.
 */
async function tryWithFallbacks(
  url: string,
  strategy: FetchStrategy,
  venue: Venue,
  todayISO: string,
  followLinks: boolean,
): Promise<Candidate[]> {
  const first = await tryUrl(url, strategy, venue, todayISO);
  if (first.candidates.length > 0) return first.candidates;
  let html = first.html;
  // The other way round: a browser can trip a shop's "verify you're human"
  // wall (Shopify) that a plain request passes.
  if (strategy === "playwright" && (!html || pageText(html, url).length < 400)) {
    console.log("   the rendered page is nearly empty — trying a plain fetch");
    const plain = await tryUrl(url, "static", venue, todayISO);
    if (plain.candidates.length > 0) return plain.candidates;
    if (plain.html && pageText(plain.html, url).length > (html ? pageText(html, url).length : 0)) html = plain.html;
  }
  if (strategy === "static" && (!html || countDates(pageText(html, url)) < 2)) {
    console.log("   no dates in the plain page — rendering it");
    const rendered = await tryUrl(url, "playwright", venue, todayISO);
    if (rendered.candidates.length > 0) return rendered.candidates;
    html = rendered.html ?? html;
  }
  if (followLinks && html) {
    for (const link of listingLinks(html, url).slice(0, 2)) {
      console.log(`   following ${link}`);
      const found = await tryWithFallbacks(link, strategy, venue, todayISO, false);
      if (found.length > 0) return found;
    }
  }
  return [];
}

async function tryUrl(
  url: string,
  strategy: FetchStrategy,
  venue: Venue,
  todayISO: string,
): Promise<{ candidates: Candidate[]; html: string | null }> {
  const html = await fetchHtml(url, strategy);
  if (!html) return { candidates: [], html: null };
  return { candidates: await candidatesFrom(html, url, venue, todayISO), html };
}

async function candidatesFrom(
  pageHtml: string,
  url: string,
  venue: Venue,
  todayISO: string,
): Promise<Candidate[]> {
  let html = pageHtml;
  // First pass: try JSON-LD structured data (free, deterministic)
  const jsonLd = extractJsonLdEvents(html, venue, todayISO);
  if (jsonLd.length > 0) {
    return jsonLd.map((event) => ({
      event,
      venue,
      sourceHtml: html,
      source: "json-ld" as const,
    }));
  }

  // Second pass: follow event-detail links — many platforms only emit
  // Event JSON-LD on detail pages, not the listing.
  const detail = await crawlDetailPages(html, url, venue, todayISO);
  if (detail.length > 0) return detail;

  // Third pass: platform-specific deterministic parsers (Squarespace,
  // WordPress Tribe Events, Dice widgets) — free, no LLM.
  const platform = extractPlatform(html, venue, todayISO);
  if (platform.length > 0) {
    return platform.map((event) => ({
      event,
      venue,
      sourceHtml: html,
      source: "json-ld" as const,
    }));
  }

  // A program list under year headings (Light Industry): read exactly.
  const listed = extractYearHeadedList(pageText(html, url), venue, todayISO);
  if (listed.length > 0) {
    return listed.map((event) => ({ event, venue, sourceHtml: html, source: "json-ld" as const }));
  }

  // A calendar feed the page links to (LiveCode.NYC's calendar.ics, a
  // Google Calendar export): exact, and no model call.
  for (const feed of feedLinks(html, url)) {
    try {
      const fromFeed = await extractFromIcs({ ...venue, icsUrl: feed }, todayISO);
      if (fromFeed.length > 0) {
        console.log(`   read ${fromFeed.length} from its calendar feed ${feed}`);
        return fromFeed;
      }
    } catch {
      /* not a feed after all */
    }
  }

  // Fallback: LLM extraction on the unstructured HTML
  if (!hasLlm()) {
    console.warn(`   no structured data and no LLM key — skipping ${venue.name}`);
    return [];
  }
  if (isQuotaExhausted()) {
    console.warn(`   quota exhausted earlier — skipping LLM for ${venue.name}`);
    return [];
  }

  // The page's readable text with link addresses, not raw markup (see
  // page-text.ts). No dates in it means nothing to extract: skip the call.
  let text = pageText(html, url);
  if (countDates(text) === 0) {
    // A Shopify or Squarespace class shop: the dates are in its product data.
    const store = await storeListingHtml(html, url);
    if (store && countDates(pageText(store, url)) > 0) {
      console.log(`   read the shop's product data for ${url}`);
      html = store;
      text = pageText(store, url);
    }
  }
  if (countDates(text) === 0) {
    console.log(`   no dates on ${url} (${text.length} chars of text) — not asking the model`);
    return [];
  }

  const userPrompt = `Venue: ${venue.name}
Venue location string: ${venue.whereTemplate}
Venue's default category: ${venue.category}
Venue's default mode: ${venue.defaultMode}
Today's date (skip anything before): ${todayISO}
Page: ${url}

Page text (links shown as [address]):
${excerptForModel(text, 30000)}`;

  // Small delay to be gentle on per-minute rate limits when the scanner
  // is looping through many venues in a row.
  llmAttempts.push(venue.name);
  await new Promise((r) => setTimeout(r, 1500));
  const reply = await callLlm(SYSTEM_PROMPT, userPrompt);
  if (reply === null) return [];
  const parsed = safeParse(reply);
  if (!parsed?.events) return [];

  const candidates: Candidate[] = [];
  for (const raw of parsed.events) {
    const event = normalize(raw, venue);
    if (!event) continue;
    event.url = groundUrl(event.url, html, url);
    candidates.push({ event, venue, sourceHtml: html, source: "llm" });
  }
  return candidates;
}

/**
 * The model writes the event's link itself, and it will invent a plausible
 * one: brooklynpoets.org/workshops/art-fall26, bedlam.org/events/2026/11/15/…,
 * metrograph.com/film/earth/. Each 404'd on the live site. Keep the model's
 * link only when that link is on the page it read; otherwise link to the page.
 */
export function groundUrl(candidate: string | null, html: string, pageUrl: string): string {
  if (!candidate) return pageUrl;
  const key = (u: string): string | null => {
    try {
      const x = new URL(u, pageUrl);
      return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase();
    } catch {
      return null;
    }
  };
  const want = key(candidate);
  if (!want) return pageUrl;
  if (want === key(pageUrl)) return candidate;
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)/gi)) {
    if (key(m[1]!.replace(/&amp;/g, "&")) === want) return candidate;
  }
  return pageUrl;
}

const DETAIL_LINK_RE =
  /\/(events?|shows?|whats-on|performances?|programs?|calendar|productions?|screenings?)\//i;

async function crawlDetailPages(
  listingHtml: string,
  baseUrl: string,
  venue: Venue,
  todayISO: string,
): Promise<Candidate[]> {
  let origin: string;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return [];
  }
  const links = new Set<string>();
  for (const m of listingHtml.matchAll(/href="([^"#]+)"/g)) {
    let href: string;
    try {
      href = new URL(m[1]!, baseUrl).toString();
    } catch {
      continue;
    }
    if (!href.startsWith(origin)) continue;
    const path = (href.slice(origin.length).split("?")[0] ?? "").replace(/\/$/, "");
    if (!DETAIL_LINK_RE.test(path)) continue;
    // Listing/index pages have short paths; detail pages nest deeper.
    if (path.split("/").filter(Boolean).length < 2) continue;
    if (href.replace(/\/$/, "") === baseUrl.replace(/\/$/, "")) continue;
    links.add(origin + path);
    if (links.size >= 12) break;
  }

  const out: Candidate[] = [];
  for (const link of links) {
    const detailHtml = await fetchHtml(link, "static");
    if (!detailHtml) continue;
    for (const event of extractJsonLdEvents(detailHtml, venue, todayISO)) {
      out.push({ event, venue, sourceHtml: detailHtml, source: "json-ld" });
    }
  }
  if (out.length > 0) {
    console.log(`   detail-crawl: ${out.length} events via JSON-LD on ${links.size} pages`);
  }
  return out;
}

function safeParse(text: string): { events?: unknown[] } | null {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as { events?: unknown[] };
  } catch {
    return null;
  }
}

function normalize(raw: unknown, venue: Venue): CalEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const day = str(r["day"]);
  const date = str(r["date"]);
  const eventTitle = str(r["event"]);
  const where = str(r["where"]) ?? venue.whereTemplate;
  const cost = str(r["cost"]) ?? "TBD";
  const category = str(r["category"]) ?? venue.category;
  const mode = str(r["mode"]) ?? venue.defaultMode;
  const flag = str(r["flag"]);
  const start = normalizeTime(str(r["start"]));
  const end = normalizeTime(str(r["end"]));
  const note = str(r["note"]);
  const url = str(r["url"]) ?? venue.url;
  if (!day || !date || !eventTitle) return null;
  return {
    day,
    date,
    event: eventTitle,
    where,
    cost,
    category: category as CalEvent["category"],
    flag: (flag as CalEvent["flag"]) ?? null,
    mode: mode as CalEvent["mode"],
    start: start ?? null,
    end: end ?? null,
    note: note ?? null,
    url,
  };
}

function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return null;
  const trimmed = decodeEntities(v).trim();
  return trimmed.length ? trimmed : null;
}

function decodeEntities(s: string): string {
  const known = s
    .replace(/&lt;br\s*\/?&gt;/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
  return decodeHtmlEntities(known).replace(/\s+/g, " ").trim();
}

export function normalizeTime(t: string | null): string | null {
  if (!t) return null;
  const s = t.trim().toLowerCase();
  // Already HH:MM
  const hhmm = s.match(/^(\d{1,2}):(\d{2})(:\d{2})?$/);
  if (hhmm) {
    const h = Number(hhmm[1]);
    if (h < 0 || h > 23) return null;
    return `${String(h).padStart(2, "0")}:${hhmm[2]}`;
  }
  // "7pm", "7 pm", "7:30 pm", "7:30pm"
  const twelveHr = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (twelveHr) {
    let h = Number(twelveHr[1]);
    const m = twelveHr[2] ?? "00";
    const meridiem = twelveHr[3];
    if (h < 1 || h > 12) return null;
    if (meridiem === "pm" && h !== 12) h += 12;
    if (meridiem === "am" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${m}`;
  }
  return null;
}

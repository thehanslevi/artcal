import type { CalEvent, EventsData } from "../../src/types";
import type { Candidate } from "./extract";
import { findDuplicateOf, canonicalDate } from "./dedupe";
import { judgeListing } from "./listing-check";
import { comparableTitle, tidyTitle } from "../../src/lib/title";
import { parseEventDate, resolveUpcomingDate } from "../../src/lib/dates";
import { offCalendar } from "./off-calendar.ts";
import { regularScreening } from "./cinema.ts";

// Art Cal is an adults' making/witnessing calendar. Children's programming
// (story times, "Art for Tots", toddler classes) is a whole separate world and
// was never the point, so it's rejected at the gate rather than scrubbed later.
export const KIDS_RE =
  /\b(kids?|tots?|high[- ]school|(day|summer|dj|art|music|youth|kids'?) camps?|lil'? studio|toddlers?|babies|baby|preschool|pre-?k|nursery|children'?s?|story ?time|ages?:?\s*\d+|pre-?college|for teens|little ones|munchkins?|socrateens|teens?|young people'?s?|youth|(for|&|and) famil(y|ies)|family (day|days|show|program|programs|workshop|workshops|night|village|dance|art|festival|fun|concert|studio|sunday|saturday|matinee|series|tour|reading|readings|story ?time|storytelling|activit(y|ies)|hour|morning|afternoon|party|celebration|crafts?)|en familia|for all ages|all[- ]ages (?!(show|shows|concert|gig|matinee|dance party)\b)\w+)\b/i;

// Art Cal is about being in an NYC room. Anything you watch or attend from home
// — a stream, a livestream, a webinar, a virtual class, a TV special — is gated.
// A title marker ("… (livestream)", "(virtual)", "stand-up special") or an
// online location both count. Kept off bare "broadcast"/"TV" so it doesn't
// catch an in-person night like Wonderville's "FORT90 BROADCAST SYSTEM".
export const STREAMING_RE =
  /\b(livestream(ed|ing)?|streaming|webinar)\b|\((?:virtual|online|recorded|streaming[^)]*)\)|\b(online|virtual)\s+(workshop|class|session|info session|event|talk|reading|course)s?\b|\bstand-?up special\b|watch party|bandcamp friday|^(online|virtual)\b|\bzoom\b|[-–]\s*online\b|\bon (netflix|hulu|hallmark|hbo|peacock|disney\+?)\b/i;

// Things a venue lists that aren't art: the bar's karaoke and trivia, its
// closures and private hires, a bakery pop-up, a sing-along to a cast album.
// Wonderville and DADA post all of it beside their shows.
export const NOT_ART_RE =
  /\b(closed for|closed\b.*\b(wedding|private|holiday)|private (event|party|booking)|karaoke|trivia|bingo|sing-?along|happy hour|bake sale|cake pop|bakery|baked ?by|brunch|open hive|watch party|game night|holiday (sale|market)|(art|craft|holiday|makers?|flea|vintage|annual) market|pottery sale|(pre-?|public |early )?registration( opens| deadline)?|info(rmation)? session|alcoholics anonymous|12[- ]step|recovery meeting|^aa$|(?<=\()reserved(?=\))|(programming|staff|board|planning) meeting|sunday service|worship|bible study|prayer|sermon|sesshin|zazen|dharma talk|sangha|love feast|(alcoholics|narcotics|overeaters|debtors|excess|sex|love addicts|co-?dependents) anonymous|al-?anon|support group|^hold(?=\s*:)|\bclosed$|^closed (on|for|through|until|today|tomorrow)\b|private shopping|speed[- ]dating|singles|dating|(holiday|networking|social|singles|industry) mixer|networking|(christmas|holiday|office) party|holiday social|gift exchange|breath-?work|sound bath|yoga|qigong|tai chi|zumba|pilates|reiki|sound healing|meditation|(member(ship)?|members'?|general|council|working group|committee|town hall) meeting|working group|work party|open house|(family|parent|prospective|new member|student) orientation|prospective|admissions|is this the right school|toy drive|meetup|member(s|ship)? (morning|evening|night|preview|hours)|members[- ]only|study (hours|hall|session)s?|^test( event| workshop| class)?$|graduation( ceremony)?|tax (empowerment|prep(aration)?|workshop|clinic|help)|bike ride|conversation (circle|group|club|hour|table)s?|c[ií]rculo de conversaci[oó]n|tree lighting|community dinner|potluck|(lessons|readings) (&|and) carols|carol service|christmas eve service|new year['’]?s eve (party|soir[eé]e|bash|celebration|ball)|cookie (decorating|ornament)s?|^(christmas (eve|day)|new year['’]?s (eve|day)|thanksgiving( day)?|independence day|memorial day|labor day)$|(eve|day|morning|evening|silent|all-day|half-day)\s+sit$)\b/i;

// A New York calendar. "Selected Shorts on Tour: … Pine Plains" and an Iowa
// museum's show of a Brooklyn paper mill are elsewhere.
export const ELSEWHERE_RE =
  /\b(in|at) (miami|sydney|london|paris|berlin|los angeles|san francisco|chicago|tokyo|toronto|philadelphia|boston|mexico city)\b|\b(miami|sydney|basel|berlin|tokyo|toronto)\s*$|\bon tour\b|\b(iowa|pine plains|purchase, ny|upstate|arizona|north carolina|virginia|lake ridge|miami beach|hasbrouck heights|washington,? d\.?c\.?)\b|[|,]\s*(phoenix|durham|philadelphia)\b|^\s*(durham|phoenix|philadelphia|austin|denver|seattle|portland|atlanta|chicago|boston|miami|los angeles|san francisco|washington|dc)\s*[|:]|\b(philadelphia|phoenix|durham|washington|dtphx|atlanta|chicago|dc|d\.c\.|boston|los angeles|san francisco|seattle|austin|denver|detroit|new orleans|nashville|houston|dallas|baltimore|pittsburgh|minneapolis|portland|toronto|montreal|london)\s*$|,\s*(DC|A[LKZR]|C[AOT]|DE|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHMV]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\s*$/i;

// Classes H.R.L. doesn't want on the calendar, from any venue or newsletter:
// pottery and ceramics, jewelry and metalsmithing, shoemaking. Only classes
// (mode "make"): a ceramics exhibition or an artist's talk still passes.
export const CRAFT_CLASS_RE =
  /\b(pottery|potter'?s|ceramics?|ceramicists?|porcelain|stoneware|earthenware|clay|wheel|wheel[- ]?throw(n|ing)?|on the wheel|(intro(duction)? to|beginner|beginning|basic|open) (the )?wheel|wheel (class|course|basics|101|series|session|bootcamp|intensive|workshop)|hand[- ]?build(ing)?|handbuilt|make an? (\w+ )?(mug|bowl|plate|vase|planter)s?|glaz(e|es|ing)|raku|slip[- ]?cast(ing)?|pinch pots?|jewel(l)?ry|jeweler|metalsmith(ing)?|silversmith(ing)?|goldsmith|enamel(l)?ing|lost[- ]wax|ring[- ]making|stone setting|bezels?|earrings?|gem ?stones?|shoe ?making|shoemaker|sneakers?|cobbl(er|ing)|slippers?|boot[- ]making|mules?)\b/i;

export function unwantedCraftClass(e: { event: string; mode: string }): boolean {
  return e.mode === "make" && CRAFT_CLASS_RE.test(e.event);
}

// A title that is only a date ("Sunday, December 13,", "DEC 14"): the model
// took a listing's date line for its name.
export const DATE_TITLE_RE =
  /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?(?:\s+\d{4})?[,.]?\s*$/i;

// The location itself is online — "Online", "Virtual", "Zoom".
const ONLINE_WHERE_RE = /^\s*(online|virtual\b|zoom\b|livestream)/i;

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "at", "on", "in", "of", "to", "for",
  "with", "by", "from", "as", "is", "are", "was", "were", "presents",
  "meeting", "event", "night",
]);

const SIMILARITY_THRESHOLD = 0.5;

function titleTokens(title: string): Set<string> {
  return new Set(
    comparableTitle(title)
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const intersection = new Set([...a].filter((x) => b.has(x)));
  const union = new Set([...a, ...b]);
  return intersection.size / union.size;
}

const VALID_CATEGORIES = new Set<CalEvent["category"]>([
  "sound",
  "dance",
  "film",
  "tech",
  "making",
  "theatre",
  "literature",
  "community",
]);

const VALID_MODES = new Set<CalEvent["mode"]>(["make", "witness"]);

const MONTH_ABBRS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

const MONTH_FULLS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

export interface GateResult {
  pass: boolean;
  reason?: string;
}

function buildDateIndex(existing: EventsData): Map<string, CalEvent[]> {
  const byDate = new Map<string, CalEvent[]>();
  for (const w of existing.weeks) {
    for (const e of w.events) {
      // Key on the canonical date so "Aug 7" and "Aug 07" share a bucket and a
      // candidate actually gets compared against same-day events in both forms.
      const key = canonicalDate(e.date);
      const arr = byDate.get(key) ?? [];
      arr.push(e);
      byDate.set(key, arr);
    }
  }
  return byDate;
}

export function makeGateRunner(
  existing: EventsData,
  todayISO: string,
  year: number,
  /**
   * Events a person took off the calendar (scripts/scanner/removed-events.json).
   * Without this, next Sunday's scan finds the same page and puts them back.
   */
  removed: CalEvent[] = [],
) {
  const dateIndex = buildDateIndex(existing);
  const removedIndex = buildDateIndex({ weeks: [{ label: "removed", events: removed }] } as EventsData);
  const today = new Date(todayISO);

  return function runGates(candidate: Candidate): GateResult {
    const { event, sourceHtml } = candidate;

    // A model sometimes copies a title's markup ("<em>Vestiges</em>").
    event.event = event.event.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (!event.event) return fail("empty title");
    if (!event.where.trim()) return fail("empty venue");

    const off = offCalendar(event);
    if (off) return fail("venue is off the calendar");
    if (unwantedCraftClass(event)) return fail("pottery, jewelry or shoemaking class");
    if (regularScreening(event)) return fail("a cinema's regular screening (special screenings only)");
    // merge.ts tidies the title after the gates ("Ailey Experience Atlanta
    // 2027" lands as "Ailey Experience Atlanta"), so check both forms.
    const titles = [event.event, tidyTitle(event.event)];
    const any = (re: RegExp) => titles.some((t) => re.test(t));
    if (any(KIDS_RE)) return fail("children's programming");
    if (any(NOT_ART_RE)) return fail("not an art event");
    if (any(DATE_TITLE_RE)) return fail("title is only a date");
    if (any(ELSEWHERE_RE) || ELSEWHERE_RE.test(event.where)) {
      return fail("not in New York City");
    }
    if (any(STREAMING_RE) || ONLINE_WHERE_RE.test(event.where)) {
      return fail("streaming / not in person");
    }

    if (!VALID_CATEGORIES.has(event.category)) {
      return fail(`invalid category: ${event.category}`);
    }
    if (!VALID_MODES.has(event.mode)) {
      return fail(`invalid mode: ${event.mode}`);
    }

    // Date parsing. Structured sources (iCal, JSON-LD, CMS) give a date with
    // its year; a model's reading gives "Jan 23", which means the next Jan 23.
    // Without that, every January listing read in December was "in the past".
    const resolved =
      ["llm", "email"].includes(candidate.source as string)
        ? resolveUpcomingDate(event.date, today)
        : event.date.trim();
    const eventDate = resolved ? parseEventDate(resolved) : null;
    if (!resolved || !eventDate) return fail(`unparseable date: ${event.date}`);
    event.date = resolved;
    const month = eventDate.getMonth();
    const day = eventDate.getDate();
    const year = eventDate.getFullYear();
    if (eventDate < today) return fail("date is in the past");
    const maxAhead = new Date(today);
    maxAhead.setMonth(maxAhead.getMonth() + 18);
    if (eventDate > maxAhead) return fail("date more than 18 months out");

    // Duplicate check: venue-stripped title similarity + venue/start-time
    // matching (see scanner/dedupe.ts). Catches "Venue: Title" vs "Title".
    const gone = findDuplicateOf(event, removedIndex.get(canonicalDate(event.date)) ?? []);
    if (gone) return fail(`removed by a person: ${(gone as CalEvent & { why?: string }).why ?? "see removed-events.json"}`);

    const existingOnDate = dateIndex.get(canonicalDate(event.date)) ?? [];
    const dup = findDuplicateOf(event, existingOnDate);
    if (dup) {
      return fail(`duplicate of existing "${dup.event}"`);
    }
    // Legacy raw-title similarity as a second net.
    const candidateTokens = titleTokens(event.event);
    for (const existingEvent of existingOnDate) {
      const existingTokens = titleTokens(existingEvent.event);
      const sim = jaccard(candidateTokens, existingTokens);
      if (sim >= SIMILARITY_THRESHOLD) {
        return fail(
          `duplicate of existing (${sim.toFixed(2)} similarity to "${existingEvent.event}")`,
        );
      }
    }

    // Anti-hallucination: the date should be discoverable in the source HTML.
    const html = sourceHtml.toLowerCase();
    const monthAbbr = MONTH_ABBRS[month];
    const monthFull = MONTH_FULLS[month];
    const monthNumStr = String(month + 1).padStart(2, "0");
    const monthNumShort = String(month + 1);
    const dayNumStr = String(day).padStart(2, "0");
    const dayNumShort = String(day);

    const candidatePatterns = [
      `${monthAbbr} ${dayNumShort}`,
      `${monthAbbr} ${dayNumStr}`,
      `${monthAbbr}. ${dayNumShort}`,
      `${monthAbbr}, ${dayNumShort}`,
      `${monthFull} ${dayNumShort}`,
      `${monthFull} ${dayNumStr}`,
      `${dayNumShort} ${monthAbbr}`,
      `${dayNumShort} ${monthFull}`,
      `${monthNumStr}/${dayNumStr}`,
      `${monthNumStr}/${dayNumShort}`,
      `${monthNumShort}/${dayNumStr}`,
      `${monthNumShort}/${dayNumShort}`,
      `${monthNumStr}-${dayNumStr}`,
      `${monthNumStr}-${dayNumShort}`,
      `${year}-${monthNumStr}-${dayNumStr}`,
      `${dayNumStr}-${monthNumStr}-${year}`,
      `${dayNumStr}/${monthNumStr}/${year}`,
    ];
    // ICS feeds carry dates in structured DTSTART form, not prose.
    const dateAppears =
      candidate.source === "ics" ||
      candidatePatterns.some((p) => html.includes(p));

    if (!dateAppears) return fail("date not literally in source HTML");

    // Anti-hallucination: title tokens should mostly appear in source
    const titleTokensForOverlap = event.event
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 3);
    if (titleTokensForOverlap.length > 0) {
      const hits = titleTokensForOverlap.filter((t) => html.includes(t)).length;
      const ratio = hits / titleTokensForOverlap.length;
      if (ratio < 0.5) return fail("title tokens missing from source");
    }

    // A model's reading has to be a listing on this page: the title and the
    // date together, not each somewhere. "Darkroom Orientation" on Dec 17
    // passed the two checks above against a homepage that mentions
    // orientations and, elsewhere, a date; it was never scheduled.
    if (
      candidate.source === "llm" &&
      judgeListing(event, { status: 200, text: sourceHtml }, { year, daysAway: 0, sharedPage: false }) !== "ok"
    ) {
      return fail("title and date aren't together on the page");
    }

    // Times sanity
    if (event.start && !isHhmm(event.start)) return fail("bad start time");
    if (event.end && !isHhmm(event.end)) return fail("bad end time");

    // Register in the date index so later candidates this run don't dup either
    const key = canonicalDate(event.date);
    const arr = dateIndex.get(key) ?? [];
    arr.push(event);
    dateIndex.set(key, arr);

    return { pass: true };
  };
}

function isHhmm(s: string): boolean {
  return /^\d{2}:\d{2}$/.test(s);
}

function fail(reason: string): GateResult {
  return { pass: false, reason };
}

import { decodeHtmlEntities } from "../../src/lib/entities.ts";

/**
 * Many studios sell classes as products: a Shopify collection, a Squarespace
 * store page. The page shows names and prices; the dates are in each
 * product's title, options ("Sat Dec 6, 2–5pm") or description. Both
 * platforms publish that data as JSON at a fixed address, so read it there.
 *
 * Returns a small HTML list (one <li> per product, its own link first) that
 * the rest of the scanner reads like any listing page, or null.
 */
export async function storeListingHtml(html: string, url: string): Promise<string | null> {
  let base: URL;
  try {
    base = new URL(url);
  } catch {
    return null;
  }
  if (/cdn\.shopify\.com|Shopify\.theme|shopify-section/i.test(html)) {
    const coll = base.pathname.match(/\/collections\/[^/]+/)?.[0];
    const rows = await shopify(`${base.origin}${coll ?? ""}/products.json?limit=250`, base.origin);
    if (rows) return rows;
  }
  if (/static1?\.squarespace\.com|Static\.SQUARESPACE_CONTEXT|squarespace-cdn/i.test(html)) {
    const sep = base.search ? "&" : "?";
    const rows = await squarespace(`${base.origin}${base.pathname}${base.search}${sep}format=json`, base.origin);
    if (rows) return rows;
  }
  return null;
}

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; NYCArtCalendarBot/1.0; +https://nyc-art-cal.vercel.app)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const strip = (s: unknown): string =>
  typeof s === "string" ? decodeHtmlEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

function li(href: string, title: string, details: string[]): string {
  const rest = details.filter(Boolean).join(" · ").slice(0, 900);
  return `<li><a href="${esc(href)}">${esc(title)}</a>${rest ? " · " + esc(rest) : ""}</li>`;
}

interface ShopifyProduct {
  title?: string;
  handle?: string;
  body_html?: string;
  variants?: { title?: string; available?: boolean }[];
}

async function shopify(jsonUrl: string, origin: string): Promise<string | null> {
  const data = (await getJson(jsonUrl)) as { products?: ShopifyProduct[] } | null;
  const items = data?.products ?? [];
  if (!items.length) return null;
  const rows = items
    .filter((p) => p.title && p.handle)
    .map((p) =>
      li(`${origin}/products/${p.handle}`, p.title!, [
        (p.variants ?? []).filter((v) => v.available !== false && v.title && v.title !== "Default Title").map((v) => v.title).join("; "),
        strip(p.body_html).slice(0, 500),
      ]),
    );
  return rows.length ? `<ul>${rows.join("\n")}</ul>` : null;
}

interface SquarespaceItem {
  title?: string;
  fullUrl?: string;
  excerpt?: string;
  body?: string;
  startDate?: number;
  endDate?: number;
  variants?: { attributes?: Record<string, string>; optionValues?: { value?: string }[] }[];
  structuredContent?: { variants?: { attributes?: Record<string, string> }[] };
}

function nyDate(ms: number): string {
  return new Date(ms).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

async function squarespace(jsonUrl: string, origin: string): Promise<string | null> {
  const data = (await getJson(jsonUrl)) as { items?: SquarespaceItem[]; upcoming?: SquarespaceItem[] } | null;
  const items = [...(data?.upcoming ?? []), ...(data?.items ?? [])];
  if (!items.length) return null;
  const rows = items
    .filter((i) => i.title)
    .map((i) => {
      const variants = [...(i.variants ?? []), ...(i.structuredContent?.variants ?? [])]
        .flatMap((v) => [
          ...Object.values((v as { attributes?: Record<string, string> }).attributes ?? {}),
          ...((v as { optionValues?: { value?: string }[] }).optionValues ?? []).map((o) => o.value ?? ""),
        ])
        .filter(Boolean);
      return li(i.fullUrl ? new URL(i.fullUrl, origin).toString() : origin, i.title!, [
        i.startDate ? nyDate(i.startDate) : "",
        [...new Set(variants)].join("; "),
        strip(i.excerpt || i.body).slice(0, 500),
      ]);
    });
  return rows.length ? `<ul>${rows.join("\n")}</ul>` : null;
}

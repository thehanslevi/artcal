import { scannedVenueNamed } from "./venue-identity.ts";

/**
 * Newsletter links carry the subscriber: a redirect like
 * click.92yemail.org/?qs=… or us.list-manage.com/…?e=<subscriber id> counts a
 * stranger's click as H.R.L.'s, and some unsubscribe the inbox. The calendar is
 * public, so those never land (Dec 2026: 100 events carried one).
 */
const TRACKER_HOST =
  /^(click|clicks|links?|email|track|trk)\.|(^|\.)(list-manage\.com|sendgrid\.net|mailgun\.org|mjt\.lu|hubspotlinks\.com|mcsv\.net|rs6\.net|klclick\d*\.com|convertkit-mail\d*\.com)$/i;
const TRACKER_PATH = /^\/(ls\/click|wf\/click|track\/click|ss\/c\/)/i;
/** Query keys that identify a subscriber or a send. */
const SUBSCRIBER = /^(mc_eid|mc_cid|c2id|_hsenc|_hsmi|mkt_tok|vero_id|vero_conv|ck_subscriber_id|oly_enc_id|oly_anon_id)$/i;
/** Mailchimp's ?e= is a 10-hex subscriber id; other sites use e= for an event. */
const MAILCHIMP_E = /^[0-9a-f]{10}$/i;

/** Utm and friends: they say nothing about the page. */
const CAMPAIGN = /^(utm_.*|mc_.*|fbclid|gclid|dclid|msclkid|igshid|yclid|_ga|_gl|srsltid)$/i;
/** Where an organization's own tracker should send people instead. */
const HOME: Record<string, string> = { "92yemail.org": "https://www.92ny.org/" };

/** The link anyone may follow, or null when the only link was a tracker. */
export function publicUrl(url: string | null | undefined, venue?: string | null): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (TRACKER_HOST.test(u.hostname) || TRACKER_PATH.test(u.pathname)) {
    const home = Object.entries(HOME).find(([d]) => u.hostname === d || u.hostname.endsWith("." + d))?.[1];
    return home ?? ((venue && scannedVenueNamed(venue)?.url) || null);
  }
  let changed = false;
  for (const k of [...u.searchParams.keys()]) {
    if (CAMPAIGN.test(k) || SUBSCRIBER.test(k) || (k === "e" && MAILCHIMP_E.test(u.searchParams.get(k) ?? ""))) {
      u.searchParams.delete(k);
      changed = true;
    }
  }
  return changed ? u.toString() : url;
}

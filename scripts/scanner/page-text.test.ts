import assert from "node:assert/strict";
import { test } from "node:test";
import { countDates, excerptForModel, listingLinks, pageText } from "./page-text.ts";

const BASE = "https://example.org/";

test("page text drops head, scripts and styles, and keeps links beside their words", () => {
  const html = `<html><head><title>X</title><style>.a{}</style><script>var big=1</script></head>
  <body><nav><a href="/about">About</a></nav>
  <ul><li><a href="/events/basics">Darkroom Basics</a> — Sat, Jan 23</li>
  <li>Film Developing &amp; Printing — Feb 7</li></ul><script>track()</script></body></html>`;
  const t = pageText(html, BASE);
  assert.ok(!/var big|track\(\)|\.a\{\}/.test(t));
  assert.ok(t.includes("Darkroom Basics [https://example.org/events/basics]"));
  assert.ok(t.includes("Film Developing & Printing — Feb 7"));
});

test("a page's listings reach the model even behind 20k characters of markup", () => {
  const head = `<head>${"<link rel='stylesheet' href='/x.css'>".repeat(600)}</head>`;
  const html = `<html>${head}<body><p>Opening night — December 12</p></body></html>`;
  assert.ok(html.length > 20000);
  assert.ok(excerptForModel(pageText(html, BASE), 30000).includes("December 12"));
});

test("dates are counted in the ways venues write them; a page without any has none", () => {
  assert.equal(countDates("Sat, Dec 5 · December 12th · 5 Jan · Thu 1/14 · 2027-01-21"), 5);
  assert.equal(countDates("About us. Membership. Contact. Rentals."), 0);
});

test("a homepage's own Calendar / Classes links are found; shop and past pages are not", () => {
  const html = `<a href="/calendar">Calendar</a> <a href="/classes-workshops">Classes &amp; Workshops</a>
    <a href="/shop">Shop</a> <a href="/events/past">Past events</a>
    <a href="https://other.org/events">Elsewhere</a> <a href="/">Home</a>`;
  const links = listingLinks(html, BASE);
  assert.deepEqual(links.slice(0, 2).sort(), ["https://example.org/calendar", "https://example.org/classes-workshops"]);
  assert.ok(!links.some((l) => /\/shop$|\/past$|other\.org/.test(l)));
});

test("short numeric dates count; prices, decimals and versions mostly don't", () => {
  assert.equal(countDates("upcoming: 4/19 contact improv · 11.25 dance practice"), 2);
  assert.equal(countDates("$12.50 · 3.14159 · 45% off"), 0);
});

test("a studio's schedule on its booking platform and its subdomain shop are listing links", () => {
  const html = `<a href="https://sutrapro.com/modega">Schedule</a>
    <a href="https://shop.example.org/collections/workshops">Workshops</a>
    <a href="https://sutrapro.com/gift-cards">Gift cards</a>`;
  const links = listingLinks(html, "https://example.org/");
  assert.ok(links.includes("https://sutrapro.com/modega"));
  assert.ok(links.includes("https://shop.example.org/collections/workshops"));
  assert.ok(!links.some((l) => /gift/.test(l)));
});

test("one event's page or a checkout on a platform isn't a listing", () => {
  const html = `<a href="https://www.eventbrite.com/e/pericles-in-concert-tickets-2001775319868?aff=x">Tickets</a>
    <a href="https://sutrapro.com/modega/checkout/Sd5niBnM1hm3kgHtNNJf">Sign Up</a>
    <a href="https://www.eventbrite.com/o/fire-ensemble-123">Our events</a>`;
  const links = listingLinks(html, "https://www.fireensemble.com/events");
  assert.ok(!links.some((l) => /\/e\/|checkout/.test(l)), links.join(" "));
  assert.ok(links.some((l) => /\/o\//.test(l)), "organizer page is a listing");
});

test("calendar feeds a page links to are found", async () => {
  const { feedLinks } = await import("./page-text.ts");
  const html = `<a href="/calendar.ics">Add</a> <a href="webcal://livecode.nyc/calendar.ics">Sub</a>
    <a href="https://www.google.com/calendar/ical/abc%40group.calendar.google.com/public/basic.ics">G</a>`;
  const feeds = feedLinks(html, "https://livecode.nyc/events.html");
  assert.ok(feeds.includes("https://livecode.nyc/calendar.ics"));
  assert.ok(feeds.some((f) => f.startsWith("https://www.google.com/calendar/ical/")));
});

test("a payment frame naming the booking site in its query isn't a booking widget", async () => {
  const { isBookingFrame } = await import("./fetchers.ts");
  assert.ok(!isBookingFrame("https://js.stripe.com/v3/controller.html#parentOrigin=https%3A%2F%2Fsutrapro.com"));
  assert.ok(!isBookingFrame("https://js.stripe.com/v3/controller.html?referrer=https%3A%2F%2Fsutrapro.com%2Fmodega"));
  assert.ok(isBookingFrame("https://app.acuityscheduling.com/schedule.php?owner=1"));
  assert.ok(isBookingFrame("https://www.sutrapro.com/embed/modega"));
});

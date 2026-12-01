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

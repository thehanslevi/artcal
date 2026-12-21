import assert from "node:assert/strict";
import { test } from "node:test";
import type { CalEvent, EventsData } from "../../src/types.ts";
import { atOtherVenue } from "./extract-jsonld.ts";
import { groundUrl } from "./extract.ts";
import { makeGateRunner } from "./gates.ts";

const PAGE = "https://brooklynpoets.org/workshops/all";

test("a model's link survives only if it's a link on the page it read", () => {
  const html = `<a href="/workshop/p/han-poetics">Han Poetics</a><a href="https://www.brooklynpoets.org/workshop/p/clean-lines/">x</a>`;
  assert.equal(groundUrl("https://brooklynpoets.org/workshop/p/han-poetics", html, PAGE), "https://brooklynpoets.org/workshop/p/han-poetics");
  assert.equal(groundUrl("https://brooklynpoets.org/workshop/p/clean-lines", html, PAGE), "https://brooklynpoets.org/workshop/p/clean-lines");
  // Invented: the real 404 that started this.
  assert.equal(groundUrl("https://brooklynpoets.org/workshops/art-fall26", html, PAGE), PAGE);
  assert.equal(groundUrl(null, html, PAGE), PAGE);
  assert.equal(groundUrl(PAGE + "/", html, PAGE), PAGE + "/");
});

test("an aggregator's event at a different venue isn't ours", () => {
  const lamama = { url: "https://www.lamama.org/whats-on", altSources: [{ url: "https://donyc.com/venues/la-mama-etc" }] };
  assert.equal(atOtherVenue({ "@id": "https://donyc.com/venues/palladium-times-square#place" }, lamama), true);
  assert.equal(atOtherVenue({ "@id": "https://donyc.com/venues/la-mama-etc#place" }, lamama), false);
  assert.equal(atOtherVenue({ name: "Ellen Stewart Theatre" }, lamama), false);
  assert.equal(atOtherVenue({ "@id": "https://donyc.com/venues/kings-theatre#place" }, { url: "https://example.org/" }), false);
});

const ev = (o: Partial<CalEvent>): CalEvent => ({
  day: "Thu", date: "Dec 17", event: "Darkroom Orientation", where: "Bushwick Community Darkroom, Bushwick",
  cost: "TBD", category: "making", flag: null, mode: "make", start: "19:00", end: null, note: null,
  url: "https://www.bushwickcommunitydarkroom.com/events", uid: "e_x", venue: "Bushwick Community Darkroom", ...o,
});

test("an event a person removed doesn't come back", () => {
  const empty = { weeks: [] } as unknown as EventsData;
  const html = "Darkroom Orientation Dec 17 7pm";
  const gate = makeGateRunner(empty, "2026-11-10", 2026, [{ ...ev({}), why: "not on the site" } as CalEvent]);
  const r = gate({ event: ev({ uid: undefined as unknown as string }), venue: {} as never, sourceHtml: html, source: "llm" });
  assert.equal(r.pass, false);
  assert.match(r.reason ?? "", /removed by a person: not on the site/);
  const other = gate({ event: ev({ date: "Dec 18", day: "Fri" }), venue: {} as never, sourceHtml: "Thu Dec 18 · Darkroom Orientation" + " menu about contact".repeat(20), source: "llm" });
  assert.equal(other.pass, true);
});

test("a model's event needs its title and date together on the page", () => {
  const gate = makeGateRunner({ weeks: [] } as unknown as EventsData, "2026-11-10", 2026);
  const pad = " menu about contact".repeat(20);
  const apart = "Darkroom orientation is required for new members." + " x".repeat(700) + " Open house Dec 17" + pad;
  const together = "Thu Dec 17 · 7:00 PM · Darkroom Orientation · $40" + pad;
  assert.equal(gate({ event: ev({}), venue: {} as never, sourceHtml: apart, source: "llm" }).reason, "title and date aren't together on the page");
  assert.deepEqual(gate({ event: ev({}), venue: {} as never, sourceHtml: together, source: "llm" }), { pass: true });
});

test("children's and teens' programmes stay off", () => {
  const gate = makeGateRunner({ weeks: [] } as unknown as EventsData, "2026-11-10", 2026);
  for (const t of ["Mozart for Munchkins: Gratitude through Music", "Socrateens Fall/Winter – final day", "Printmaking for Teens"]) {
    const r = gate({ event: ev({ event: t }), venue: {} as never, sourceHtml: t + " Dec 17", source: "llm" });
    assert.equal(r.reason, "children's programming", t);
  }
});

test("bar listings that aren't art, and tour stops out of town, don't pass", async () => {
  const { ELSEWHERE_RE, NOT_ART_RE } = await import("./gates.ts");
  for (const t of ["Closed for a Wedding!", "Karaoke", "Gourmet Cake Pop-Up with bakedbycaitlyn", "Sing-Along Wicked", "Killer Queen Open Hive Night"]) {
    assert.ok(NOT_ART_RE.test(t), t);
  }
  for (const t of ["Deep Listening Lounge", "Synthesthesia", "Free Time Jazz Quintet", "Open VCR Night"]) {
    assert.ok(!NOT_ART_RE.test(t), t);
  }
  assert.ok(ELSEWHERE_RE.test("Selected Shorts on Tour: Stissing Center, Pine Plains, New York"));
  assert.ok(ELSEWHERE_RE.test("Stanley Museum of Art at the University of Iowa, Iowa City"));
  assert.ok(ELSEWHERE_RE.test("Garner Performing Arts Center, Garner, NC"));
  assert.ok(!ELSEWHERE_RE.test("DADA, Ridgewood"));
  assert.ok(!ELSEWHERE_RE.test("Pioneer Works, 159 Pioneer St, Red Hook"));
});

test("a model's January listing read in late November is next January, not past", () => {
  const page =
    "<h1>Classes</h1><p>Our winter term of darkroom classes is open for registration. Members get a discount on every class listed below.</p>" +
    "<li>Darkroom Basics — Saturday, January 23 — sign up</li><li>Film Developing — Sunday, February 7 — sign up</li>";
  const run = makeGateRunner({ weeks: [] } as unknown as EventsData, "2026-11-30", 2026);
  const event = {
    day: "Sat", date: "Jan 23", event: "Darkroom Basics", where: "Gowanus Darkroom",
    cost: "TBD", category: "making", flag: null, mode: "make", start: null, end: null,
    note: null, url: null,
  } as unknown as CalEvent;
  const r = run({ event, sourceHtml: page, source: "llm" } as never);
  assert.equal(r.reason, undefined);
  assert.equal(r.pass, true);
  assert.equal(event.date, "Jan 23 2027");
});

test("markets, sales, registration dates, online sessions and youth classes don't pass", async () => {
  const { NOT_ART_RE } = await import("./gates.ts");
  for (const t of ["Holiday Sale", "Annual Holiday Market", "Session 1 Pre-Registration", "Session 1 Public Registration", "Virtual Info Session: JCAL Arts Classes"]) {
    assert.ok(NOT_ART_RE.test(t), t);
  }
  for (const t of ["Market Street Blues", "Intro to Wet Plate with Sam Dole", "Holiday Caroling 2026!"]) {
    assert.ok(!NOT_ART_RE.test(t), t);
  }
  const run = makeGateRunner({ weeks: [] } as unknown as EventsData, "2026-12-01", 2026);
  const page = "<p>" + "x ".repeat(120) + "</p><li>Revelations Around the World Online Workshop Dec 5</li><li>Young People’s Art Jan 3</li>";
  for (const [title, date] of [["'Revelations' Around the World Online Workshop", "Dec 5"], ["Young People's Art – Winter 27/Sun", "Jan 3"]]) {
    const event = { day: "Sat", date, event: title, where: "NYC", cost: "TBD", category: "dance", flag: null, mode: "make", start: null, end: null, note: null, url: null } as unknown as CalEvent;
    assert.equal(run({ event, sourceHtml: page, source: "llm" } as never).pass, false, title);
  }
});

test("a calendar's events in other cities and recovery meetings don't pass; London theatre on screen does", async () => {
  const { ELSEWHERE_RE, NOT_ART_RE } = await import("./gates.ts");
  assert.ok(ELSEWHERE_RE.test("Art Basel Miami"));
  assert.ok(ELSEWHERE_RE.test("NeurIPS Sydney"));
  assert.ok(ELSEWHERE_RE.test("Reading in Los Angeles"));
  assert.ok(!ELSEWHERE_RE.test("London's West End: Giant - The Play"));
  assert.ok(!ELSEWHERE_RE.test("Paris, Texas"));
  assert.ok(NOT_ART_RE.test("AA"));
  assert.ok(!NOT_ART_RE.test("AA Bronson in conversation"));
});

test("venues off the calendar stay off, by their site or their name, newsletters included", async () => {
  const { offCalendar } = await import("./off-calendar.ts");
  assert.ok(offCalendar({ url: "https://urbanglass.org/classes/x", venue: "Somewhere", where: "" }));
  assert.ok(offCalendar({ url: "https://www.brooklynclayindustries.com/c", venue: "BCI Studio - Building 62", where: "" }));
  assert.ok(offCalendar({ url: null, venue: "", where: "UrbanGlass, 647 Fulton St" }));
  assert.ok(offCalendar({ url: "https://www.bkmetalworks.com/calendar", venue: "Brooklyn Metal Works", where: "" }));
  assert.equal(offCalendar({ url: "https://rbpmw-efanyc.org/x", venue: "Robert Blackburn Printmaking Workshop", where: "" }), null);
});

test("pottery, jewelry and shoemaking classes stay off; exhibitions and other classes don't", async () => {
  const { unwantedCraftClass } = await import("./gates.ts");
  for (const t of ["Saturday Morning Beginner Wheel!", "Pottery: Handbuilding", "Intro to Glaze w/Matt Katz", "Welcome to BKMW: Jewelry with Foley", "The Essential Bezel", "HOLD: Jewelry Making Class", "Introduction to Shoe Making", "2-day Slides & Mule Making Workshop", "8 Week Ceramic Session – Williamsburg"]) {
    assert.ok(unwantedCraftClass({ event: t, mode: "make" }), t);
  }
  for (const t of ["Drypoint & Stencil Monoprint", "Intro to Wet Plate", "Introduction to Kiln Cast Glass", "Darkroom 101"]) {
    assert.ok(!unwantedCraftClass({ event: t, mode: "make" }), t);
  }
  assert.ok(!unwantedCraftClass({ event: "Vestiges: ceramics by YoonJee Kwak", mode: "witness" }));
});

test("cinemas keep special screenings only; one-night microcinemas keep everything", async () => {
  const { regularScreening } = await import("./cinema.ts");
  const at = (venue: string, url: string, event: string, note: string | null = null, category = "film") =>
    ({ venue, where: venue, url, event, note, category, mode: "witness" }) as never;
  assert.ok(regularScreening(at("Metrograph", "https://metrograph.com/film/x", "The Piano")));
  assert.ok(regularScreening(at("IFC Center", "https://www.ifccenter.com/films/x", "Some New Release")));
  assert.equal(regularScreening(at("Metrograph", "https://metrograph.com/film/x", "On Cinematography: A Conversation with Arthur Jafa")), null);
  assert.equal(regularScreening(at("Museum of the Moving Image", "https://movingimage.org/x", "Desperately Seeking Susan with Susan Seidelman in person")), null);
  assert.equal(regularScreening(at("Film at Lincoln Center", "https://www.filmlinc.org/x", "La Gradiva", "With Marine Atlan.")), null);
  assert.equal(regularScreening(at("Spectacle", "https://www.spectacletheater.com/x", "DIGGING (Q and A Friday 12/4)")), null);
  assert.equal(regularScreening(at("Light Industry", "https://lightindustry.org/x", "Pat O'Neill, Program 2")), null);
  assert.equal(regularScreening(at("Museum of the Moving Image", "https://movingimage.org/x", "Jim Henson exhibition tour", null, "community")), null);
});

test("a year-headed program list is read exactly, upcoming dates only", async () => {
  const { extractYearHeadedList } = await import("./dated-list.ts");
  const venue = { name: "Light Industry", url: "https://lightindustry.org/calendar/", category: "film", defaultMode: "witness", whereTemplate: "Light Industry, Williamsburg" } as never;
  const text = [
    "Calendar [https://lightindustry.org/calendar/]", "2026",
    "January 20 : Early Films by Pat O'Neill [https://www.lightindustry.org/patoneill]",
    "February 3 : Members' Night [https://www.lightindustry.org/membersnight]",
    "March 14 : Sumiko Haneda's The Poem of the Hayachine Valley [https://www.lightindustry.org/haneda] presented by The Theater of the Matters",
    "December 8 : Three by Anne Haugsgjerd [https://www.lightindustry.org/haugsgjerd]",
    "December 15 : The Western from B-Z [https://www.lightindustry.org/western]", "2027",
    "January 12 : Chris Marker + Alexander Medvedkin [https://www.lightindustry.org/marker]",
  ].join("\n");
  const got = extractYearHeadedList(text, venue, "2026-12-04");
  assert.deepEqual(got.map((e) => `${e.date} ${e.event}`), [
    "Dec 8 Three by Anne Haugsgjerd", "Dec 15 The Western from B-Z", "Jan 12 2027 Chris Marker + Alexander Medvedkin",
  ]);
  assert.equal(got[0]!.url, "https://www.lightindustry.org/haugsgjerd");
});

test("room bookings and internal meetings aren't events", async () => {
  const { NOT_ART_RE } = await import("./gates.ts");
  for (const t of ["Main Hall (reserved)", "BPC Programming Meeting", "Board Meeting"]) assert.ok(NOT_ART_RE.test(t), t);
  for (const t of ["Sunday Sounds", "Reserved Seating Concert", "Meeting Place: a reading"]) assert.ok(!NOT_ART_RE.test(t), t);
});

test("a building's calendar, socials and wellness aren't art events (Dec 2026)", async () => {
  const { NOT_ART_RE, DATE_TITLE_RE, ELSEWHERE_RE } = await import("./gates.ts");
  for (const t of [
    "Christian Singles Group Speed Dating", "Sunday Service", "Bible Study Group", "Excess Anonymous",
    "HOLD: Intro to Pneumatics with Programmable Air", "Recirculation CLOSED", "RED SHIFT Breathwork Journey",
    "Cancer Survivor Sound Bath Ceremony", "Zumba® Holiday Dance Party", "Godmade Christmas Party",
    "Artists of Color Council Meeting", "Suzuki Prospective Family Orientation", "Green Elephant Holiday Mixer & Gift Exchange",
  ]) assert.ok(NOT_ART_RE.test(t), t);
  for (const t of [
    "Solder Your Own Gear: The Glitchy Video Mixer", "Fools Mass", "Anonymous Sonic Artist Creates",
    "Darkroom Orientation", "Open Studios", "Hold Me Closer: a dance piece", "Closed Circuit",
  ]) assert.ok(!NOT_ART_RE.test(t), t);
  for (const t of ["Sunday, December 13,", "DEC 14", "Sat Dec 19 2026"]) assert.ok(DATE_TITLE_RE.test(t), t);
  for (const t of ["December Open Mic", "Dec 14: Holiday on Ice"]) assert.ok(!DATE_TITLE_RE.test(t), t);
  for (const w of ["Washington, DC", "Solar Myth, Philadelphia", "Durham | Claude Community x Tavily Build Day", "TechWalk | Phoenix, 12/12"]) {
    assert.ok(ELSEWHERE_RE.test(w), w);
  }
  for (const w of ["Washington Heights", "Phoenix (band) at DADA", "The Philadelphia Story"]) assert.ok(!ELSEWHERE_RE.test(w), w);
});

test("an event on a venue's own page is at that venue unless the page names another place", async () => {
  const { isScannedVenue, scannedVenueNamed } = await import("./venue-identity.ts");
  for (const [e, v] of [
    ["Judson Meeting Room", "Judson Memorial Church"], ["Caveat", "Caveat NYC"], ["34 W 37th St", "Hack Manhattan"],
    ["ErF", "ERF Gallery"], ["Footlight Underground at the Windjammer", "Footlight Presents (Windjammer)"],
  ]) assert.ok(isScannedVenue(e!, v!), `${e} / ${v}`);
  for (const [e, v] of [["Hex House", "Wavefield"], ["Solar Myth", "The Arm"], ["Brooklyn Army Terminal", "The Arm"], ["Prospect Park", "Socrates Sculpture Park"]]) {
    assert.ok(!isScannedVenue(e!, v!), `${e} / ${v}`);
  }
  assert.equal(scannedVenueNamed("Lincoln Center Presents")?.name, "Lincoln Center");
  // Its old location line is Lincoln Center's, never Film at Lincoln Center's.
  assert.equal(scannedVenueNamed("Lincoln Center (Summer for the City)")?.name, "Lincoln Center");
  assert.equal(scannedVenueNamed("Starr Bar"), null);
});

test("a holiday's name alone and a zen sit aren't events", async () => {
  const { NOT_ART_RE } = await import("./gates.ts");
  for (const t of ["Christmas Eve", "Christmas Day", "New Year’s Eve Sit", "Hack Manhattan Goes to the 2600 Meetup"]) assert.ok(NOT_ART_RE.test(t), t);
  for (const t of ["A Christmas Eve Concert", "Sit-In: a sound piece"]) assert.ok(!NOT_ART_RE.test(t), t);
});

test("no gate turns an event away for being on a booking platform", async () => {
  const { NOT_ART_RE, ELSEWHERE_RE } = await import("./gates.ts");
  for (const t of ["luma.com/abc", "eventbrite.com/e/x", "pools.events/event/y", "partiful.com/e/z", "ma.to/event/nick-hallett-voice-portraits-12-dec-2026"]) {
    assert.ok(!NOT_ART_RE.test(t) && !ELSEWHERE_RE.test(t), t);
  }
});

test("pottery classes by another name, kids' ages with a colon, members-only mornings (Dec 12 scan)", async () => {
  const { CRAFT_CLASS_RE, NOT_ART_RE } = await import("./gates.ts");
  for (const t of ["Hand Building Course", "Wheel Bootcamp w/Tiffany Saw", "Make a Soup Bowl", "Make a Mug"]) assert.ok(CRAFT_CLASS_RE.test(t), t);
  for (const t of ["Screen Printing", "Introduction to Kiln Cast Glass", "Light Up: Lamp Design and Assembly"]) assert.ok(!CRAFT_CLASS_RE.test(t), t);
  for (const t of ["Member Morning", "Members-Only Preview", "Silent Study Hours", "Closed on Christmas Eve & Christmas Day!", "Test Workshop", "Graduation Ceremony", "MELT Event: Tax Empowerment for Movers and Makers!", "Time’s UP! Annual New Year’s Eve Bike Ride", "Conversation Circle / Círculo de Conversación SECOND BIRTHDAY", "Study Hours: Group Reading", "Tree Lighting & Holiday Crafting", "Cookie Ornament Workshop"]) assert.ok(NOT_ART_RE.test(t), t);
});

test("family programs and pottery classes by any name stay off (Dec 12)", async () => {
  const { CRAFT_CLASS_RE, KIDS_RE } = await import("./gates.ts");
  for (const t of [
    "Music Explorers: Music Appreciation for All Ages!",
    "Navidad, Calpulli Mexican Dance Company All-Ages Family Show",
    "Art for Families: Relationships",
    "All Ages Artmaking: Sky Remix Collage",
    "En Familia | 49th Annual Three Kings Day Parade and Community Celebration",
    "Summer Family Night",
    "Acting Ages: 12-15",
    "Uptown Stories Family Reading",
    "All Ages Printmaking: Collagraphs with Blackburn Printshop",
    "Pre-College String Orchestra Conducted by Nico Olarte-Hayes",
  ]) assert.ok(KIDS_RE.test(t), t);
  for (const t of ["The Family Dog", "Family Jewels LOL", "All-ages show: Shellac", "West Side Familia"]) assert.ok(!KIDS_RE.test(t), t);
  for (const t of [
    "Advanced Wheel: Scale and Composition with Joël Brodovsky Adams",
    "Mold-Making and Casting for Ceramicists with Livia Miller",
    "Blue & White Porcelain Painting Workshop",
  ]) assert.ok(CRAFT_CLASS_RE.test(t), t);
  for (const t of ["Intro to Intaglio", "Bowl Turning for Beginners"]) assert.ok(!CRAFT_CLASS_RE.test(t), t);
});

test("a multi-site venue keeps the borough its listing names (Makerspace NYC, Staten Island)", async () => {
  const { placeOf } = await import("./merge.ts");
  const { VENUES } = await import("./venues.ts");
  const mk = VENUES.find((v) => v.name === "Makerspace NYC")!;
  const p = placeOf("Makerspace NYC, Staten Island", mk);
  assert.equal(p.where, "Makerspace NYC, Staten Island");
  assert.notEqual(p.address, "41-28 39th St");
});

test("a platform page's links: the organizer's own pages, never the platform's citywide listings", async () => {
  const { listingLinks } = await import("./page-text.ts");
  const html = `<a href="/events/new-york/anytime/workshops">Workshops</a>
    <a href="/venue/klausgallery/events">Upcoming events</a>
    <a href="/discover">Discover events</a>
    <a href="/venue/other-place">Other venue events</a>`;
  const links = listingLinks(html, "https://ma.to/venue/klausgallery");
  assert.ok(!links.some((l) => /new-york|discover|other-place/.test(l)), links.join(" "));
  const studio = listingLinks(`<a href="/modega/schedule">Class schedule</a><a href="/explore">Explore classes</a>`, "https://sutrapro.com/modega");
  assert.deepEqual(studio, ["https://sutrapro.com/modega/schedule"]);
  const site = listingLinks(`<a href="https://ma.to/venue/klausgallery">Events</a>`, "https://klausgallery.com");
  assert.deepEqual(site, ["https://ma.to/venue/klausgallery"]);
});

test("a class billed as virtual is online (Dec 15)", async () => {
  const { STREAMING_RE } = await import("./gates.ts");
  assert.ok(STREAMING_RE.test("Virtual Bookbinding I: Introduction to Softcover Books"));
  assert.ok(!STREAMING_RE.test("Bookbinding IV: Intermediate Hardcover/Inboard Binding"));
});

test("a touring program's other-city dates stay off (Ailey Experience, Dec 15)", async () => {
  const { ELSEWHERE_RE } = await import("./gates.ts");
  for (const t of ["Next Stop Comedy at Water's End Brewery in Lake Ridge", "Ailey Experience Atlanta", "Ailey Experience DC", "Ailey Experience Chicago"]) assert.ok(ELSEWHERE_RE.test(t), t);
  for (const t of ["Ailey Extension Hip Hop", "Water Music: Music for LA", "Lola"]) assert.ok(!ELSEWHERE_RE.test(t), t);
});

test("the gates check the title as it will land, after tidying (Dec 18 2026)", () => {
  const gate = makeGateRunner({ weeks: [] } as unknown as EventsData, "2026-11-10", 2026);
  const t = "Ailey Experience Atlanta 2027";
  const r = gate({ event: ev({ event: t }), venue: {} as never, sourceHtml: t + " Dec 17", source: "llm" });
  assert.equal(r.reason, "not in New York City");
});

test("teen camps, Zoom sessions and dinners stay off (Dec 20 2026)", async () => {
  const { KIDS_RE, NOT_ART_RE, STREAMING_RE } = await import("./gates.ts");
  for (const t of ["High School Music Production & DJ Intensives", "Lil' Studio at Harlem Library", "Summer Camps for Teens"]) assert.ok(KIDS_RE.test(t), t);
  for (const t of ["Japanese Woodblock- Online (Zoom) Sessions with Nandini Chirimar", "Bookbinding on Zoom"]) assert.ok(STREAMING_RE.test(t), t);
  for (const t of ["This Month’s Community Dinner on the Last Sunday", "New Year's Eve Soirée '27", "Winter Potluck"]) assert.ok(NOT_ART_RE.test(t), t);
  for (const t of ["Summer Producer Program NYC", "Riso with John Andrews", "Mezzotint with Devraj Dakoji", "Drag Camp Cabaret"]) {
    assert.ok(!KIDS_RE.test(t) && !NOT_ART_RE.test(t) && !STREAMING_RE.test(t), t);
  }
});

test("newsletter links never carry the subscriber onto the public calendar (Dec 21 2026)", async () => {
  const { publicUrl } = await import("./public-url.ts");
  assert.equal(publicUrl("https://click.92yemail.org/?qs=AAAAexample", "92NY"), "https://www.92ny.org/");
  assert.equal(publicUrl("https://us.list-manage.com/AbCdEfGh?e=0123456789&c2id=fedcba98", "Nowhere We Know"), null);
  assert.equal(publicUrl("https://u36594909.ct.sendgrid.net/ls/click?upn=u001.abc", null), null);
  assert.equal(publicUrl("https://mailchi.mp/93c787f53a01/bmm-announcements?e=abcdef0123"), "https://mailchi.mp/93c787f53a01/bmm-announcements");
  assert.equal(publicUrl("https://brooklynpoets.org/workshop/p/river?utm_source=News&utm_medium=email"), "https://brooklynpoets.org/workshop/p/river");
  // Left alone: ordinary links, an event id named e, a bare domain.
  for (const u of ["https://summerstage.org", "https://example.org/tickets?e=4471", "https://events.brooklynpoets.org/events/1"]) assert.equal(publicUrl(u), u);
  const { NOT_ART_RE } = await import("./gates.ts");
  assert.ok(NOT_ART_RE.test("Christmas Eve: Readings & Carols"));
});

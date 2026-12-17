// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { availableStarts, mergeWindows, offerText, parseGuests, windowLink, activeBookings, type Booking } from "../lib/slots/offers";
import { findTimes } from "../lib/slots/find";
import { defaultPersonal, sanitize, workingWindows, zonedTime } from "../lib/slots/personal";
import { allow, clientIp } from "../lib/slots/limit";

const T = (s: string) => Date.parse(s);
const iso = (s: string) => new Date(s).toISOString();

test("mergeWindows joins touching and overlapping windows", () => {
  const out = mergeWindows([
    { start: iso("2030-01-07T10:00Z"), end: iso("2030-01-07T11:00Z") },
    { start: iso("2030-01-07T11:00Z"), end: iso("2030-01-07T12:00Z") },
    { start: iso("2030-01-07T11:30Z"), end: iso("2030-01-07T12:30Z") },
    { start: iso("2030-01-07T14:00Z"), end: iso("2030-01-07T15:00Z") },
  ]);
  assert.deepEqual(out, [
    { start: iso("2030-01-07T10:00Z"), end: iso("2030-01-07T12:30Z") },
    { start: iso("2030-01-07T14:00Z"), end: iso("2030-01-07T15:00Z") },
  ]);
});

test("availableStarts skips busy, past and too-soon times", () => {
  const w = [{ start: iso("2030-01-07T10:00Z"), end: iso("2030-01-07T12:00Z") }];
  const busy: [number, number][] = [[T("2030-01-07T10:30Z"), T("2030-01-07T11:00Z")]];
  assert.deepEqual(availableStarts(w, 30, busy, T("2030-01-01T00:00Z")), [iso("2030-01-07T10:00Z"), iso("2030-01-07T11:00Z"), iso("2030-01-07T11:30Z")]);
  // 90 minutes of notice from 10:00 leaves only 11:30
  assert.deepEqual(availableStarts(w, 30, busy, T("2030-01-07T10:00Z"), 90), [iso("2030-01-07T11:30Z")]);
});

test("findTimes leaves out busy events and honours the conflict mode", () => {
  const day = new Date(2030, 0, 7); // a Monday, local time
  const at = (h: number) => new Date(2030, 0, 7, h).toISOString();
  const events = [
    { start: at(12), end: at(13), allDay: false, busy: true, external: false }, // internal 1:1
    { start: at(15), end: at(16), allDay: false, busy: true, external: true }, // investor call
    { start: at(0), end: at(23), allDay: true, busy: true }, // all-day events never block
  ];
  const opts = { days: [day], from: "10:00", to: "18:00", duration: 30, now: new Date(2030, 0, 1).getTime() };
  const spans = (c: "check" | "internal" | "ignore") => findTimes(events, { ...opts, conflicts: c }).map((w) => [new Date(w.start).getHours(), new Date(w.end).getHours()]);
  assert.deepEqual(spans("check"), [[10, 12], [13, 15], [16, 18]]);
  assert.deepEqual(spans("internal"), [[10, 15], [16, 18]]);
  assert.deepEqual(spans("ignore"), [[10, 18]]);
});

test("offerText lists each window under its day with the link", () => {
  const text = offerText([{ start: iso("2030-01-07T10:00Z"), end: iso("2030-01-07T12:00Z") }], ["UTC"], "https://x.test/meet/abc", 30);
  assert.match(text, /^Do any of these times \(UTC\) work for a 30 min call\?/);
  assert.ok(text.includes("https://x.test/meet/abc"));
  assert.ok(text.includes("10am - 12pm"));
});

test("windowLink adds from/to to links with or without a query", () => {
  assert.match(windowLink("https://x.test/meet/a", 0, 1), /\/meet\/a\?from=/);
  assert.match(windowLink("https://x.test/meet/a?k=1", 0, 1), /\?k=1&from=/);
});

test("parseGuests cleans, dedupes and rejects bad emails", () => {
  assert.deepEqual(parseGuests("A@x.com, b@y.com; a@x.com me@z.com", "me@z.com"), ["a@x.com", "b@y.com"]);
  assert.deepEqual(parseGuests(undefined, "me@z.com"), []);
  assert.equal(parseGuests("not-an-email", "me@z.com"), null);
  assert.equal(parseGuests("a@x.com,<script>@x.com", "me@z.com"), null);
});

test("activeBookings drops bookings whose calendar event was deleted", () => {
  const b = (eventId: string, at: string): Booking => ({ name: "n", email: "e@x.com", start: iso("2030-01-07T10:00Z"), end: iso("2030-01-07T10:30Z"), eventId, at });
  const listedAt = T("2029-12-01T00:00Z");
  const kept = activeBookings([b("still-there", "2029-11-01T00:00Z"), b("deleted", "2029-11-01T00:00Z"), b("brand-new", "2029-12-01T00:00:30Z")], new Set(["still-there"]), listedAt, listedAt);
  assert.deepEqual(kept.map((x) => x.eventId), ["still-there", "brand-new"]);
});

test("zonedTime handles DST: a skipped hour moves forward", () => {
  // 2:30am on 2030-03-10 does not exist in New York; it should land at 3:30 EDT (07:30Z)
  assert.equal(new Date(zonedTime("America/New_York", 2030, 3, 10, 2, 30)).toISOString(), "2030-03-10T07:30:00.000Z");
  assert.equal(new Date(zonedTime("Asia/Kolkata", 2030, 1, 7, 10, 0)).toISOString(), "2030-01-07T04:30:00.000Z");
});

test("personal link: working windows follow the weekday hours in its zone", () => {
  const p = { ...defaultPersonal("Asia/Kolkata"), enabled: true, daysAhead: 7, minNotice: 0 };
  const ws = workingWindows(p, T("2030-01-06T00:00Z")); // a Sunday
  assert.ok(ws.length >= 5);
  assert.equal(ws[0].start, "2030-01-07T04:30:00.000Z"); // Monday 10:00 IST
  assert.equal(ws[0].end, "2030-01-07T12:30:00.000Z"); // Monday 18:00 IST
});

test("personal settings: junk input keeps the previous values", () => {
  const prev = defaultPersonal("UTC");
  const out = sanitize({ duration: "abc", tz: "Not/AZone", slug: "../../etc", maxPerDay: -5, hours: "nope" }, prev);
  assert.equal(out.duration, prev.duration);
  assert.equal(out.tz, "UTC");
  assert.equal(out.slug, prev.slug);
  assert.ok(out.maxPerDay >= 0);
  assert.deepEqual(out.hours, prev.hours);
});

test("rate limit allows max calls per window, then blocks", () => {
  const k = `t:${Math.random()}`;
  assert.ok(allow(k, 2, 1000, 0));
  assert.ok(allow(k, 2, 1000, 10));
  assert.ok(!allow(k, 2, 1000, 20));
  assert.ok(allow(k, 2, 1000, 2000));
});

test("clientIp only trusts headers the setup sets", () => {
  const req = (h: Record<string, string>) => new Request("http://x", { headers: h });
  const spoof = { "x-real-ip": "6.6.6.6", "x-forwarded-for": "6.6.6.6, 2.2.2.2" };
  assert.equal(clientIp(req(spoof), {}), "2.2.2.2"); // self-hosted: proxy-added last entry, never x-real-ip
  assert.equal(clientIp(req({ "x-real-ip": "1.1.1.1" }), { VERCEL: "1" }), "1.1.1.1");
  assert.equal(clientIp(req({ ...spoof, "cf-connecting-ip": "3.3.3.3" }), { SLOTS_TRUST_PROXY: "cf-connecting-ip" }), "3.3.3.3");
  assert.equal(clientIp(req({}), {}), "local");
});

test("file storage: read, write, conflict check and update", async () => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.SLOTS_DEMO;
  delete process.env.VERCEL;
  process.env.SLOTS_DATA_DIR = mkdtempSync(path.join(tmpdir(), "slots-test-"));
  const store = await import("../lib/slots/store");
  assert.equal(await store.readJSON("offers/x.json"), null);
  assert.ok(await store.writeJSON("offers/x.json", { n: 1 }));
  const cur = await store.readJSON<{ n: number }>("offers/x.json");
  assert.deepEqual(cur?.data, { n: 1 });
  assert.ok(await store.writeJSON("offers/x.json", { n: 2 }, cur!.etag));
  assert.equal(await store.writeJSON("offers/x.json", { n: 3 }, cur!.etag), false); // stale etag loses
  // 20 updates at once must all land
  await Promise.all(Array.from({ length: 20 }, () => store.updateJSON<{ n: number }>("offers/x.json", (x) => ({ n: x.n + 1 }))));
  assert.equal((await store.readJSON<{ n: number }>("offers/x.json"))?.data.n, 22);
  assert.deepEqual(await store.listKeys("offers/"), ["offers/x.json"]);
  await store.removeKey("offers/x.json");
  assert.equal(await store.readJSON("offers/x.json"), null);
});

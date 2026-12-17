// Public booking API for a slot link or the personal link.
//   GET  /api/meet/<id>  -> times still open (busy times and other events' titles never leave the server)
//   POST /api/meet/<id>  -> { start, name, email, note } books it on the owner's calendar with a Meet link
// <id> is either a one-off offer id or the personal link's slug.
import { calendarState, createEvent, deleteEvent } from "../../../../lib/slots/google";
import { activeBookings, availableStarts, type Booking, type Offer, type PublicOffer, MAX_GUESTS, parseGuests } from "../../../../lib/slots/offers";
import { dayKeyIn, fullDays, withBuffers, workingWindows, type Personal } from "../../../../lib/slots/personal";
import { allow, clientIp } from "../../../../lib/slots/limit";
import { readJSON, updateJSON, type Stored } from "../../../../lib/slots/store";
import { OWNER_NAME as OWNER } from "../../../../lib/slots/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID = /^[a-z0-9-]{3,32}$/;
const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;
const MAX_MULTI = 20;
const MAX_PER_EMAIL = 2; // upcoming bookings one email can hold on one link
// Names and notes end up in a Google invite sent from the owner's account: no links in them.
const URLISH = /(https?:\/\/|www\.|@|\b[\w-]+\.[a-z]{2,}\b)/i;
const stripLinks = (t: string) => t.replace(/\S*(https?:\/\/|www\.)\S*|\S*\b[\w-]+\.[a-z]{2,}\b\S*/gi, "[link removed]");
const tooMany = () => Response.json({ error: "Too many tries. Please wait a few minutes." }, { status: 429 });
const noStore = { "cache-control": "no-store" };

type Source =
  | { kind: "offer"; key: string; stored: Stored<Offer> }
  | { kind: "personal"; key: string; stored: Stored<Personal> };

async function load(id: string): Promise<Source | null> {
  if (!ID.test(id)) return null;
  const offer = await readJSON<Offer>(`offers/${id}.json`);
  if (offer) return { kind: "offer", key: `offers/${id}.json`, stored: offer };
  const personal = await readJSON<Personal>("personal.json");
  if (personal && personal.data.enabled && personal.data.slug === id) return { kind: "personal", key: "personal.json", stored: personal };
  return null;
}

type Cal = { ids: Set<string>; listedAt: number };

/** Open start times, plus what the calendar looked like (to re-check at booking time). */
async function openStarts(src: Source, now = Date.now()): Promise<{ starts: string[]; cal: Cal }> {
  const none = { starts: [], cal: { ids: new Set<string>(), listedAt: now } };
  if (src.kind === "offer") {
    const o = src.stored.data;
    if (o.status !== "open" || (o.multi && o.bookings.length >= MAX_MULTI)) return none;
    const min = new Date(Math.max(now, Math.min(...o.windows.map((w) => Date.parse(w.start))))).toISOString();
    const max = new Date(Math.max(...o.windows.map((w) => Date.parse(w.end)))).toISOString();
    if (min >= max) return none;
    const c = await calendarState(min, max, o.id, o.conflicts || "check");
    // our own bookings count as busy even before Google shows them (two guests at once),
    // unless their event was deleted from the calendar
    for (const b of activeBookings(o.bookings, c.ids, c.listedAt, now)) c.busy.push([Date.parse(b.start), Date.parse(b.end)]);
    return { starts: availableStarts(o.windows, o.duration, c.busy, now, 10), cal: c };
  }
  const p = src.stored.data;
  const windows = workingWindows(p, now);
  if (!windows.length) return none;
  const c = await calendarState(new Date(now - 6 * 3600000).toISOString(), windows[windows.length - 1].end);
  const active = activeBookings(p.bookings, c.ids, c.listedAt, now);
  const busy = withBuffers([...c.busy, ...active.map((b) => [Date.parse(b.start), Date.parse(b.end)] as [number, number])], p);
  const full = fullDays({ ...p, bookings: active }, now);
  const starts = availableStarts(windows, p.duration, busy, now, p.minNotice).filter((s) => !full.has(dayKeyIn(p.tz, Date.parse(s))));
  return { starts, cal: c };
}

function info(src: Source) {
  if (src.kind === "offer") {
    const o = src.stored.data;
    const full = o.status === "open" && o.multi && o.bookings.length >= MAX_MULTI;
    return { duration: o.duration, title: o.title, tz: o.ownerTz, status: full ? ("booked" as const) : o.status, multi: o.multi, bookings: o.bookings };
  }
  const p = src.stored.data;
  return { duration: p.duration, title: p.title, tz: p.tz, status: "open" as const, multi: true, bookings: p.bookings };
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  if (!allow(`get:${clientIp(req)}`, 60, 60000)) return tooMany();
  const src = await load(params.id);
  if (!src) return new Response("Not found", { status: 404 });
  const i = info(src);
  let starts: string[] = [];
  try {
    starts = (await openStarts(src)).starts;
  } catch {
    return Response.json({ error: "Could not read the calendar right now. Try again in a minute." }, { status: 502, headers: noStore });
  }
  const pub: PublicOffer = { id: params.id, kind: src.kind, ownerName: OWNER, duration: i.duration, status: i.status, ownerTz: i.tz, starts };
  return Response.json(pub, { headers: noStore });
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  // Only the booking page itself may book: another site can't make visitors' browsers do it.
  const site = req.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin" && site !== "none") || !(req.headers.get("content-type") || "").includes("application/json")) {
    return Response.json({ error: "Please book from the booking page." }, { status: 403 });
  }
  const ip = clientIp(req);
  if (!allow(`post:${ip}`, 6, 10 * 60000) || !allow(`postday:${ip}`, 15, 86400000)) return tooMany();
  const b = ((await req.json().catch(() => null)) || {}) as { start?: string; name?: string; email?: string; note?: string; guests?: unknown };
  const name = String(b.name || "").trim().slice(0, 80);
  const email = String(b.email || "").trim().slice(0, 120);
  const note = stripLinks(String(b.note || "").trim().slice(0, 1000));
  if (!name) return Response.json({ error: "Please add your name." }, { status: 400 });
  if (URLISH.test(name)) return Response.json({ error: "Please use just your name." }, { status: 400 });
  if (!EMAIL.test(email)) return Response.json({ error: "Please add a valid email." }, { status: 400 });
  if (!allow(`email:${email.toLowerCase()}`, 4, 86400000)) return tooMany();
  const guests = parseGuests(b.guests, email);
  if (!guests) return Response.json({ error: "One of the guest emails doesn't look right." }, { status: 400 });
  if (guests.length > MAX_GUESTS) return Response.json({ error: `You can add up to ${MAX_GUESTS} guests.` }, { status: 400 });
  // the same per-day cap for every guest, so the link can't be used to spam someone with invites
  if (guests.some((g) => !allow(`email:${g}`, 4, 86400000))) return tooMany();

  const src = await load(params.id);
  if (!src) return new Response("Not found", { status: 404 });
  const i = info(src);
  if (i.status !== "open") return Response.json({ error: "This link has already been used." }, { status: 409 });
  if (src.kind === "offer" && i.multi && i.bookings.length >= MAX_MULTI) return Response.json({ error: "This link is full." }, { status: 409 });

  let starts: string[];
  let cal: Cal;
  try {
    ({ starts, cal } = await openStarts(src));
  } catch {
    return Response.json({ error: "Could not read the calendar right now. Try again in a minute." }, { status: 502 });
  }
  const mine = activeBookings(i.bookings, cal.ids, cal.listedAt).filter((x) => x.email.toLowerCase() === email.toLowerCase() && Date.parse(x.end) > Date.now());
  if (i.multi && mine.length >= MAX_PER_EMAIL) {
    return Response.json({ error: "You already have a call booked from this link. Reply to that invite to change it." }, { status: 409 });
  }
  const start = starts.find((s) => Date.parse(s) === Date.parse(String(b.start)));
  if (!start) return Response.json({ error: "That time was just taken. Please pick another." }, { status: 409 });
  const end = new Date(Date.parse(start) + i.duration * 60000).toISOString();

  // Reserve first, re-checking against the latest saved copy, so two people can't grab the same time.
  const booking: Booking = { name, email, guests: guests.length ? guests : undefined, note: note || undefined, start, end, eventId: "", at: `${new Date().toISOString()}#${Math.random().toString(36).slice(2, 8)}` };
  const s0 = Date.parse(start), e0 = Date.parse(end);
  let saved: unknown;
  try {
    saved = await updateJSON<Offer | Personal>(src.key, (cur) => {
      const live = activeBookings(cur.bookings, cal.ids, cal.listedAt);
      if (src.kind === "offer") {
        const o = cur as Offer;
        if (o.status !== "open" || (o.multi && o.bookings.length >= MAX_MULTI)) return null;
        if (live.some((x) => Date.parse(x.start) < e0 && Date.parse(x.end) > s0)) return null;
        return { ...o, bookings: [...o.bookings, booking], status: o.multi ? "open" : "booked" };
      }
      const p = cur as Personal;
      if (!p.enabled) return null;
      if (withBuffers(live.map((x) => [Date.parse(x.start), Date.parse(x.end)] as [number, number]), p).some(([x, y]) => x < e0 && y > s0)) return null;
      const day = dayKeyIn(p.tz, s0);
      if (p.maxPerDay && live.filter((x) => dayKeyIn(p.tz, Date.parse(x.start)) === day).length >= p.maxPerDay) return null;
      return { ...p, bookings: [...p.bookings.filter((x) => Date.parse(x.end) > Date.now() - 30 * 86400000), booking].slice(-300) };
    });
  } catch {
    saved = null;
  }
  if (!saved) return Response.json({ error: "Someone just booked that time. Please pick another." }, { status: 409 });

  let ev: { id: string; hangoutLink?: string } | null = null;
  try {
    ev = await createEvent(
      {
        summary: i.title.replace(/\{name\}/g, () => name),
        description: [`Booked by ${name} (${email}) through ${new URL(req.url).host}.`, guests.length ? `\nGuests: ${guests.join(", ")}` : "", note ? `\nNote: ${note}` : ""].join(""),
        start: { dateTime: start, timeZone: i.tz },
        end: { dateTime: end, timeZone: i.tz },
        attendees: [{ email, displayName: name }, ...guests.map((g) => ({ email: g }))],
        guestsCanModify: false,
        extendedProperties: { private: { slotsOffer: params.id } },
      },
      { meet: true, notify: true },
    );
  } catch (e) {
    console.error("slots: createEvent failed", (e as Error).message);
    await updateJSON<Offer | Personal>(src.key, (cur) => {
      cur.bookings = cur.bookings.filter((x) => x.at !== booking.at);
      if (src.kind === "offer" && !(cur as Offer).multi) (cur as Offer).status = "open";
      return cur;
    }).catch(() => null);
    return Response.json({ error: "Could not create the invite just now. Please try again in a minute." }, { status: 502 });
  }

  const holdIds: string[] = [];
  await updateJSON<Offer | Personal>(src.key, (cur) => {
    holdIds.length = 0;
    const bk = cur.bookings.find((x) => x.at === booking.at);
    if (bk) {
      bk.eventId = ev!.id;
      bk.meet = ev!.hangoutLink;
    }
    if (src.kind === "offer") {
      const o = cur as Offer;
      if (!o.multi && o.holdIds.length) {
        holdIds.push(...o.holdIds);
        o.holdIds = [];
      }
    }
    return cur;
  }).catch((e) => console.error("slots: could not save booking details", (e as Error).message));
  if (holdIds.length) await Promise.all(holdIds.map((h) => deleteEvent(h).catch(() => null)));
  return Response.json({ ok: true, start, end, meet: ev?.hangoutLink || null, ownerName: OWNER });
}

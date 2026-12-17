// Owner only (password-protected by middleware): turn a held time into the real meeting,
// for when a guest replies by email instead of using the link (Vimcal: click a Hold block).
//   POST { id, start, name, email }  -> invite with a Meet link, other holds cleared
import { createEvent, deleteEvent } from "../../../../../lib/slots/google";
import { MAX_GUESTS, parseGuests, type Booking, type Offer } from "../../../../../lib/slots/offers";
import { readJSON, updateJSON } from "../../../../../lib/slots/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;

export async function POST(req: Request) {
  const b = ((await req.json().catch(() => null)) || {}) as { id?: string; start?: string; name?: string; email?: string };
  const id = String(b.id || "");
  if (!/^[a-z0-9-]{3,32}$/.test(id)) return new Response("Not found", { status: 404 });
  const name = String(b.name || "").trim().slice(0, 80);
  // "a@x.com, b@y.com": the first is the person, the rest are guests on the same invite
  const [email = "", ...rest] = String(b.email || "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  if (!name) return new Response("Add their name", { status: 400 });
  if (!EMAIL.test(email) || email.length > 120) return new Response("Add a valid email", { status: 400 });
  const guests = parseGuests(rest, email);
  if (!guests) return new Response("One of the emails doesn't look right", { status: 400 });
  if (guests.length > MAX_GUESTS) return new Response(`Up to ${MAX_GUESTS} extra emails`, { status: 400 });

  const cur = await readJSON<Offer>(`offers/${id}.json`);
  if (!cur) return new Response("Not found", { status: 404 });
  const o = cur.data;
  if (o.status !== "open") return new Response("This link is already booked or cancelled", { status: 409 });
  const s0 = Date.parse(String(b.start));
  const e0 = s0 + o.duration * 60000;
  if (!Number.isFinite(s0) || !o.windows.some((w) => Date.parse(w.start) <= s0 && e0 <= Date.parse(w.end))) {
    return new Response("Pick a time inside the held times", { status: 400 });
  }
  const start = new Date(s0).toISOString();
  const end = new Date(e0).toISOString();

  let ev: { id: string; hangoutLink?: string };
  try {
    ev = await createEvent(
      {
        summary: o.title.replace(/\{name\}/g, () => name),
        description: `Confirmed from a held time on ${new URL(req.url).host}.`,
        start: { dateTime: start, timeZone: o.ownerTz },
        end: { dateTime: end, timeZone: o.ownerTz },
        attendees: [{ email, displayName: name }, ...guests.map((g) => ({ email: g }))],
        guestsCanModify: false,
        extendedProperties: { private: { slotsOffer: id } },
      },
      { meet: true, notify: true },
    );
  } catch (e) {
    return new Response(`Could not create the invite: ${(e as Error).message}`, { status: 502 });
  }

  const booking: Booking = { name, email, guests: guests.length ? guests : undefined, start, end, eventId: ev.id, meet: ev.hangoutLink, at: `${new Date().toISOString()}#${Math.random().toString(36).slice(2, 8)}` };
  const clear: string[] = [];
  await updateJSON<Offer>(`offers/${id}.json`, (x) => {
    clear.length = 0;
    x.bookings = [...x.bookings, booking];
    if (!x.multi) {
      x.status = "booked";
      clear.push(...x.holdIds);
      x.holdIds = [];
    }
    return x;
  });
  await Promise.all(clear.map((h) => deleteEvent(h).catch(() => null)));
  return Response.json({ ok: true, start, end, meet: ev.hangoutLink || null });
}

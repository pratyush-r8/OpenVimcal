// Owner only (password-protected by middleware): create, list and cancel offers.
import { createEvent, deleteEvent, markGone } from "../../../../lib/slots/google";
import { CONFLICTS, defaultHoldTitle, EVENT_COLORS, mergeWindows, newId, type Conflicts, type Offer, type Window } from "../../../../lib/slots/offers";
import { validTz } from "../../../../lib/slots/personal";
import { DEFAULT_TITLE } from "../../../../lib/slots/config";
import { listKeys, readJSON, writeJSON } from "../../../../lib/slots/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const keys = await listKeys("offers/");
  const offers = (await Promise.all(keys.map((k) => readJSON<Offer>(k)))).flatMap((r) => (r ? [r.data] : []));
  offers.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const shown = offers.slice(0, 40);
  await markGone(shown.flatMap((o) => o.bookings));
  return Response.json({ offers: shown }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const b = ((await req.json().catch(() => null)) || {}) as Partial<Offer> & { windows?: Window[] };
  if (!Array.isArray(b.windows)) return new Response("Pick at least one future time", { status: 400 });
  const okWindow = (w: unknown): w is Window => !!w && typeof w === "object" && !isNaN(Date.parse((w as Window).start)) && !isNaN(Date.parse((w as Window).end));
  const windows = mergeWindows(b.windows.filter(okWindow).filter((w) => Date.parse(w.end) > Date.now()));
  const duration = Math.max(5, Math.min(480, Math.round(Number(b.duration) || 30)));
  if (!windows.length) return new Response("Pick at least one future time", { status: 400 });
  if (!windows.some((w) => Date.parse(w.end) - Math.max(Date.now(), Date.parse(w.start)) >= duration * 60000)) {
    return new Response(`None of these times fit a ${duration} min call`, { status: 400 });
  }
  if (windows.length > 60) return new Response("Too many windows", { status: 400 });
  const offer: Offer = {
    id: newId(),
    createdAt: new Date().toISOString(),
    title: String(b.title || DEFAULT_TITLE).slice(0, 140),
    duration,
    windows,
    ownerTz: validTz(b.ownerTz) ? b.ownerTz : "UTC",
    multi: !!b.multi,
    holds: !!b.holds,
    holdIds: [],
    holdTitle: typeof b.holdTitle === "string" && b.holdTitle.trim() ? b.holdTitle.trim().slice(0, 140) : undefined,
    holdColor: typeof b.holdColor === "string" && EVENT_COLORS[b.holdColor] ? b.holdColor : "5",
    conflicts: CONFLICTS.includes(b.conflicts as Conflicts) ? (b.conflicts as Conflicts) : "check",
    bookings: [],
    status: "open",
  };
  if (offer.holds) {
    const holdTitle = offer.holdTitle || defaultHoldTitle(offer.title);
    const made = await Promise.all(
      windows.map((w) =>
        createEvent(
          {
            summary: holdTitle,
            description: `Held for a slot link: /meet/${offer.id}. Removed automatically once someone books.`,
            start: { dateTime: w.start, timeZone: offer.ownerTz },
            end: { dateTime: w.end, timeZone: offer.ownerTz },
            colorId: offer.holdColor,
            reminders: { useDefault: false },
            extendedProperties: { private: { slotsHold: offer.id } },
          },
          { meet: false, notify: false },
        ).catch(() => null),
      ),
    );
    offer.holdIds = made.flatMap((e) => (e?.id ? [e.id as string] : []));
  }
  await writeJSON(`offers/${offer.id}.json`, offer);
  return Response.json({ offer });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[a-z0-9-]{3,32}$/.test(id)) return new Response("Not found", { status: 404 });
  const cur = await readJSON<Offer>(`offers/${id}.json`);
  if (!cur) return new Response("Not found", { status: 404 });
  const offer = cur.data;
  await Promise.all(offer.holdIds.map(deleteEvent));
  offer.holdIds = [];
  if (offer.status === "open") offer.status = "cancelled";
  await writeJSON(`offers/${id}.json`, offer);
  return Response.json({ offer });
}

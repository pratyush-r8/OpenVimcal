// Owner only (password-protected by middleware): read and save the personal link settings.
import { defaultPersonal, sanitize, validTz, type Personal } from "../../../../lib/slots/personal";
import { markGone } from "../../../../lib/slots/google";
import { DEFAULT_TITLE } from "../../../../lib/slots/config";
import { readJSON, writeJSON } from "../../../../lib/slots/store";
import { PUBLIC_DEMO } from "../../../../components/DemoBanner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const cur = await readJSON<Personal>("personal.json");
  const personal = cur?.data || defaultPersonal(undefined, DEFAULT_TITLE);
  await markGone(personal.bookings);
  // hosted demo: the personal link is shared by every visitor, so never show who booked it
  if (PUBLIC_DEMO) personal.bookings = [];
  return Response.json({ personal }, { headers: { "cache-control": "no-store" } });
}

export async function PUT(req: Request) {
  // hosted demo: one personal link for every visitor, so its settings stay as they are
  if (PUBLIC_DEMO) return new Response("Personal link settings can't be changed in the demo. Run your own copy to try them.", { status: 403 });
  const input = ((await req.json().catch(() => null)) || {}) as Partial<Personal>;
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readJSON<Personal>("personal.json");
    const next = sanitize(input, cur?.data || defaultPersonal(validTz(input.tz) ? input.tz : undefined, DEFAULT_TITLE));
    // a one-off link with the same id would win, so the personal link can't take that name
    if (next.slug !== cur?.data.slug && (await readJSON(`offers/${next.slug}.json`))) {
      return new Response("That link name is taken. Pick another.", { status: 409 });
    }
    next.bookings = cur?.data.bookings || []; // bookings are never set from the form (so "gone" marks never get saved)
    if (await writeJSON("personal.json", next, cur?.etag)) return Response.json({ personal: next });
  }
  return new Response("Busy, try again", { status: 409 });
}

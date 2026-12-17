// Owner only (password-protected by middleware): the owner's events for the picker grid.
import { connection, listEvents } from "../../../../lib/slots/google";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  const conn = await connection();
  if (!conn.connected) return Response.json({ connected: false, events: [] });
  if (!start || !end) return new Response("start and end needed", { status: 400 });
  try {
    const demoViewer = /(?:^|;\s*)demo_id=([\w-]+)/.exec(req.headers.get("cookie") || "")?.[1] || "";
    const events = await listEvents(start, end, demoViewer);
    return Response.json({ connected: true, email: conn.email, events }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ connected: true, email: conn.email, events: [], error: (e as Error).message }, { status: 502 });
  }
}

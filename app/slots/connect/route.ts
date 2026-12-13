// Starts the one-time Google sign-in that lets /slots read and write the owner's calendar.
import { authUrl } from "../../../lib/slots/google";
import { writeJSON } from "../../../lib/slots/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return new Response("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel first.", { status: 500 });
  }
  const origin = new URL(req.url).origin;
  const state = crypto.randomUUID();
  await writeJSON("oauth-state.json", { state, at: Date.now() });
  return Response.redirect(authUrl(origin, state), 302);
}

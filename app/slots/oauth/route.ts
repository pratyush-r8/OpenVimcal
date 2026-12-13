// Google sends the browser back here after sign-in. Saves the refresh token in private storage.
import { exchangeCode } from "../../../lib/slots/google";
import { readJSON, writeJSON } from "../../../lib/slots/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const saved = await readJSON<{ state: string; at: number }>("oauth-state.json");
  if (!code || !state || !saved || saved.data.state !== state || Date.now() - saved.data.at > 15 * 60000) {
    return new Response(`Sign-in failed (${url.searchParams.get("error") || "bad or expired state"}). Go back to /slots and try again.`, { status: 400 });
  }
  await writeJSON("oauth-state.json", { state: "", at: 0 });
  try {
    await exchangeCode(url.origin, code);
  } catch (e) {
    return new Response(`Google sign-in failed: ${(e as Error).message}`, { status: 400 });
  }
  return Response.redirect(`${url.origin}/slots`, 302);
}

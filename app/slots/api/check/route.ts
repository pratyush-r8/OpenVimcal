// Owner only (password-protected): sanity-check the Google keys without revealing them.
// Shows only what Google Cloud itself shows: the secret's length and last 4 characters.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const id = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const secret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  return Response.json(
    {
      clientIdSet: !!id,
      clientIdEnds: id.slice(-30),
      secretLength: secret.length,
      secretStartsGOCSPX: secret.startsWith("GOCSPX-"),
      secretEnds: secret.slice(-4),
      rawSecretHadWhitespace: (process.env.GOOGLE_CLIENT_SECRET || "") !== secret,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

import { NextResponse, type NextRequest } from "next/server";

// /slots is the owner's private picker: a browser password prompt with user SLOTS_USER
// (default "owner") and password SLOTS_PASSWORD. Guests use /meet/<id>, which is public.
function slotsAuthorized(req: NextRequest) {
  const pass = process.env.SLOTS_PASSWORD;
  // no password, the example one, or a short one: stay locked
  if (!pass || pass === "change-me" || pass.length < 12) return false;
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  const [user, ...rest] = atob(h.slice(6)).split(":");
  return user === (process.env.SLOTS_USER || "owner") && rest.join(":") === pass;
}

// Changes to /slots must come from the /slots page itself, not a form on another site
// riding on the browser's saved password.
function sameSiteWrite(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin && new URL(origin).host !== req.headers.get("host")) return false;
  // a cross-site <form> can only send form or text bodies, never JSON
  if (req.method === "POST" || req.method === "PUT") return (req.headers.get("content-type") || "").includes("application/json");
  return true;
}

export function middleware(req: NextRequest) {
  if (!sameSiteWrite(req)) return new NextResponse("Forbidden", { status: 403 });
  // the demo has a fake calendar: open locally, and in production only with SLOTS_PUBLIC_DEMO=1
  if (process.env.SLOTS_DEMO === "1" && (process.env.NODE_ENV !== "production" || process.env.SLOTS_PUBLIC_DEMO === "1")) {
    const res = NextResponse.next();
    if (!req.cookies.get("demo_id")) res.cookies.set("demo_id", crypto.randomUUID(), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 86400 * 30 });
    return res;
  }
  if (slotsAuthorized(req)) return NextResponse.next();
  return new NextResponse("Password needed", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="slots", charset="UTF-8"', "cache-control": "no-store" },
  });
}
export const config = { matcher: ["/slots/:path*", "/slots"] };

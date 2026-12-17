// Small in-memory rate limiter. Each server instance keeps its own counts, so this slows
// down a script hammering the booking page; it is not a hard global limit.
const hits: Map<string, number[]> = ((globalThis as unknown as { __slotsHits?: Map<string, number[]> }).__slotsHits ??= new Map());

/** True if `key` has made fewer than `max` calls in the last `windowMs`. Counts this call. */
export function allow(key: string, max: number, windowMs: number, now = Date.now()) {
  const recent = (hits.get(key) || []).filter((t) => t > now - windowMs);
  const ok = recent.length < max;
  if (ok) recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, v] of Array.from(hits.entries())) if (!v.some((t) => t > now - 3600000)) hits.delete(k);
  }
  return ok;
}

// Who is booking, for the rate limits. Visitors can send any header they like, so only trust one
// your own setup sets:
//   - on Vercel: x-real-ip (Vercel overwrites it)
//   - SLOTS_TRUST_PROXY=<header>: e.g. cf-connecting-ip behind Cloudflare, x-real-ip behind nginx
//     with "proxy_set_header X-Real-IP $remote_addr"
//   - otherwise: the last x-forwarded-for entry, which your proxy (Caddy, nginx, Traefik) adds
export function clientIp(req: Request, env: Record<string, string | undefined> = process.env) {
  const h = (n: string) => req.headers.get(n) || "";
  const trusted = env.SLOTS_TRUST_PROXY?.trim().toLowerCase() || (env.VERCEL ? "x-real-ip" : "");
  const v = trusted && trusted !== "x-forwarded-for" ? h(trusted) : h("x-forwarded-for").split(",").pop() || "";
  return v.trim() || "local";
}

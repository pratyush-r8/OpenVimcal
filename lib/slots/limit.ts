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

export function clientIp(req: Request) {
  return (req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "local").trim();
}

// Personal booking link (Vimcal "Personal Links", Calendly style): an always-on link at
// /meet/<slug> that offers your working hours, minus busy time, buffers and minimum notice.
// Pure helpers here are safe for the browser too.
import type { Booking, Window } from "./offers";

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type Personal = {
  enabled: boolean;
  slug: string;
  title: string; // invite title, {name} becomes the guest's name
  duration: number; // minutes
  tz: string; // working hours are in this zone
  hours: Record<Weekday, [string, string][]>; // "HH:MM" ranges, empty = day off
  bufferBefore: number; // minutes free before each meeting
  bufferAfter: number; // minutes free after
  minNotice: number; // minutes from now
  daysAhead: number; // how far ahead people can book
  maxPerDay: number; // 0 = no cap
  bookings: Booking[];
};

export const SLUG = /^[a-z0-9-]{3,32}$/;

export function defaultPersonal(tz = "UTC", title = "Meeting <> {name}"): Personal {
  const work: [string, string][] = [["10:00", "18:00"]];
  return {
    enabled: false,
    slug: "intro",
    title,
    duration: 30,
    tz,
    hours: { mon: work, tue: work, wed: work, thu: work, fri: work, sat: [], sun: [] },
    bufferBefore: 0,
    bufferAfter: 10,
    minNotice: 240,
    daysAhead: 14,
    maxPerDay: 4,
    bookings: [],
  };
}

export function validTz(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Clean up settings coming from the owner's form. Anything malformed keeps the previous value. */
export function sanitize(raw: unknown, prev: Personal): Personal {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, lo: number, hi: number, d: number) => {
    if (v === undefined || v === null || v === "") return d;
    const n = Number(v);
    if (Number.isNaN(n)) return d;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  };
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  const hours = { ...prev.hours };
  const inHours = input.hours && typeof input.hours === "object" ? (input.hours as Record<string, unknown>) : null;
  if (inHours) {
    for (const d of WEEKDAYS) {
      const list = inHours[d];
      if (!Array.isArray(list)) continue;
      const ranges = list.filter(
        (r): r is [string, string] =>
          Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "string" && time.test(r[0]) && (time.test(r[1]) || r[1] === "24:00") && r[0] < r[1],
      );
      hours[d] = ranges.slice(0, 4).map(([x, y]) => [x, y]);
    }
  }
  const slug = typeof input.slug === "string" ? input.slug.toLowerCase() : prev.slug;
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 140) : "";
  return {
    ...prev,
    enabled: typeof input.enabled === "boolean" ? input.enabled : prev.enabled,
    slug: SLUG.test(slug) ? slug : prev.slug,
    title: title || prev.title,
    duration: num(input.duration, 5, 480, prev.duration),
    tz: validTz(input.tz) ? input.tz : prev.tz,
    hours,
    bufferBefore: num(input.bufferBefore, 0, 240, prev.bufferBefore),
    bufferAfter: num(input.bufferAfter, 0, 240, prev.bufferAfter),
    minNotice: num(input.minNotice, 0, 60 * 24 * 14, prev.minNotice),
    daysAhead: num(input.daysAhead, 1, 90, prev.daysAhead),
    maxPerDay: num(input.maxPerDay, 0, 20, prev.maxPerDay),
  };
}

// ---------- time zone math without libraries ----------

/** Offset of `tz` from UTC at instant `t`, in ms (IST = +19800000). */
export function tzOffset(tz: string, t: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(t));
  const get = (k: string) => Number(parts.find((p) => p.type === k)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return asUtc - Math.floor(t / 1000) * 1000;
}

/** The instant when the wall clock in `tz` reads y-m-d h:mi. */
export function zonedTime(tz: string, y: number, m: number, d: number, h: number, mi: number) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const t1 = guess - tzOffset(tz, guess);
  const t2 = guess - tzOffset(tz, t1);
  const real = [t1, t2].filter((t) => t + tzOffset(tz, t) === guess);
  // Clocks going back: the time exists twice, take the first. Clocks going forward:
  // the time doesn't exist, so move forward (2:30am becomes 3:30am), never back.
  return real.length ? Math.min(...real) : Math.max(t1, t2);
}

/** Calendar date parts in `tz` for instant t. */
function ymd(tz: string, t: number) {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
  const [y, m, d] = s.split("-").map(Number);
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date(t)).toLowerCase().slice(0, 3) as Weekday;
  return { y, m, d, wd, key: s };
}

/** Working-hour windows from now until daysAhead, in the owner's zone. */
export function workingWindows(p: Personal, now = Date.now()): Window[] {
  const out: Window[] = [];
  const today = ymd(p.tz, now);
  for (let i = 0; i <= p.daysAhead; i++) {
    // step through calendar dates, not 24h jumps (a 23h or 25h day would skip or repeat one)
    const cal = new Date(Date.UTC(today.y, today.m - 1, today.d + i));
    const y = cal.getUTCFullYear(), m = cal.getUTCMonth() + 1, d = cal.getUTCDate();
    const wd = WEEKDAYS[(cal.getUTCDay() + 6) % 7];
    for (const [a, b] of p.hours[wd] || []) {
      const [ah, am] = a.split(":").map(Number);
      const [bh, bm] = b.split(":").map(Number);
      const s = zonedTime(p.tz, y, m, d, ah, am);
      const e = zonedTime(p.tz, y, m, d, bh, bm);
      if (e > now) out.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString() });
    }
  }
  // de-dupe (two loop steps can land on the same date around DST)
  const seen = new Set<string>();
  return out.filter((w) => (seen.has(w.start) ? false : (seen.add(w.start), true)));
}

/** Busy times widened by the buffers, so a meeting never sits right against another. */
export function withBuffers(busy: [number, number][], p: Personal): [number, number][] {
  return busy.map(([a, b]) => [a - p.bufferAfter * 60000, b + p.bufferBefore * 60000]);
}

/** Days that already hit the daily cap (keys like 2026-12-08 in the owner's zone). */
export function fullDays(p: Personal, now = Date.now()) {
  if (!p.maxPerDay) return new Set<string>();
  const count = new Map<string, number>();
  for (const b of p.bookings) {
    if (Date.parse(b.end) < now) continue;
    const k = ymd(p.tz, Date.parse(b.start)).key;
    count.set(k, (count.get(k) || 0) + 1);
  }
  return new Set(Array.from(count.entries()).filter(([, n]) => n >= p.maxPerDay).map(([k]) => k));
}

export function dayKeyIn(tz: string, t: number) {
  return ymd(tz, t).key;
}

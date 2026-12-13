// "Find times" (Vimcal: auto-fill open availability): free gaps on the next few workdays.
import type { Window } from "./offers";

type Busy = { start: string; end: string; allDay: boolean; busy: boolean; holdFor?: string; external?: boolean };

const parseHM = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Days to search: today (if any work time is left) and then weekdays, in the browser's zone. */
export function workdays(count: number, now = Date.now()): Date[] {
  const out: Date[] = [];
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export function findTimes(
  events: Busy[],
  opts: { days: Date[]; from: string; to: string; duration: number; conflicts?: "check" | "ignore" | "internal"; now?: number },
): Window[] {
  const now = opts.now ?? Date.now();
  // earliest start: 30 min from now, rounded up to the next quarter hour
  const q = 15 * 60000;
  const earliest = Math.ceil((now + 30 * 60000) / q) * q;
  const need = opts.duration * 60000;
  const conflicts = opts.conflicts || "check";
  const busy = events
    .filter((e) => !e.allDay && (e.busy || e.holdFor))
    .filter((e) => conflicts === "check" || (conflicts === "internal" && e.external))
    .map((e) => [Date.parse(e.start), Date.parse(e.end)] as const)
    .sort((a, b) => a[0] - b[0]);
  const out: Window[] = [];
  for (const day of opts.days) {
    const base = new Date(day);
    const startD = new Date(base);
    startD.setHours(0, parseHM(opts.from), 0, 0);
    const endD = new Date(base);
    endD.setHours(0, parseHM(opts.to), 0, 0);
    let a = Math.max(startD.getTime(), earliest);
    const b = endD.getTime();
    if (a >= b) continue;
    for (const [bs, be] of busy) {
      if (be <= a || bs >= b) continue;
      if (bs - a >= need) out.push({ start: new Date(a).toISOString(), end: new Date(bs).toISOString() });
      a = Math.max(a, be);
      if (a >= b) break;
    }
    if (b - a >= need) out.push({ start: new Date(a).toISOString(), end: new Date(b).toISOString() });
  }
  return out;
}

// Offers: a set of time windows the owner shares with someone. Pure helpers are safe for the browser.

export type Window = { start: string; end: string }; // ISO instants
export type Booking = {
  name: string;
  email: string;
  guests?: string[]; // extra people on the same invite
  note?: string;
  start: string;
  end: string;
  eventId: string;
  meet?: string;
  at: string;
  gone?: boolean; // set when shown to the owner: the calendar event was deleted or moved
};

/**
 * Bookings that still hold their time. A booking whose calendar event is gone (deleted or
 * moved in Google Calendar) frees its slot. `ids` = event ids seen on the calendar at `listedAt`;
 * bookings still being made (no event id yet, or newer than that list) always count.
 */
export function activeBookings(bookings: Booking[], ids: Set<string>, listedAt: number, now = Date.now()) {
  return bookings.filter(
    (b) => Date.parse(b.end) > now && (!b.eventId || ids.has(b.eventId) || Date.parse(b.at.split("#")[0]) > listedAt - 120000),
  );
}
/** check = never double book; ignore = guests can book over anything; internal = over internal meetings only. */
export type Conflicts = "check" | "ignore" | "internal";
export const CONFLICTS: Conflicts[] = ["check", "ignore", "internal"];

/** Google Calendar's event colors, by colorId. */
export const EVENT_COLORS: Record<string, [string, string]> = {
  "1": ["Lavender", "#7986cb"],
  "2": ["Sage", "#33b679"],
  "3": ["Grape", "#8e24aa"],
  "4": ["Flamingo", "#e67c73"],
  "5": ["Banana", "#f6bf26"],
  "6": ["Tangerine", "#f4511e"],
  "7": ["Peacock", "#039be5"],
  "8": ["Graphite", "#616161"],
  "9": ["Blueberry", "#3f51b5"],
  "10": ["Basil", "#0b8043"],
  "11": ["Tomato", "#d50000"],
};

export function defaultHoldTitle(title: string) {
  return `Hold: ${title.replace(/\s*<>\s*\{name\}|\{name\}/g, "").trim() || "call"}`;
}

export type Offer = {
  id: string;
  demoOwner?: string; // hosted demo only: which visitor made it
  createdAt: string;
  title: string; // event title, e.g. "Sam <> {name}"
  duration: number; // minutes
  windows: Window[];
  ownerTz: string;
  multi: boolean; // allow more than one booking
  holds: boolean; // block the windows on the calendar until booked
  holdIds: string[];
  holdTitle?: string; // title of the hold blocks (default "Hold: <title>")
  holdColor?: string; // Google event colorId "1".."11" (default "5", yellow)
  conflicts?: Conflicts; // what counts as busy for this link (default "check")
  bookings: Booking[];
  status: "open" | "booked" | "cancelled";
};

/** Public view of an offer: no titles of other events, no booking details. */
export type PublicOffer = {
  id: string;
  kind: "offer" | "personal";
  ownerName: string;
  duration: number;
  status: Offer["status"];
  ownerTz: string;
  starts: string[]; // available start instants
};

export function newId() {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

/** Merge overlapping or touching windows and sort them. */
export function mergeWindows(ws: Window[]): Window[] {
  const sorted = ws
    .map((w) => [Date.parse(w.start), Date.parse(w.end)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out.map(([a, b]) => ({ start: new Date(a).toISOString(), end: new Date(b).toISOString() }));
}

/** Start times a guest can pick: every `step` minutes inside each window, skipping busy and past times. */
export function availableStarts(windows: Window[], duration: number, busy: [number, number][], now = Date.now(), minNoticeMin = 0): string[] {
  const dur = duration * 60000;
  const step = Math.min(duration, 30) * 60000;
  const earliest = now + minNoticeMin * 60000;
  const out: string[] = [];
  for (const w of mergeWindows(windows)) {
    const ws = Date.parse(w.start);
    const we = Date.parse(w.end);
    for (let t = ws; t + dur <= we; t += step) {
      if (t < earliest) continue;
      if (busy.some(([a, b]) => a < t + dur && b > t)) continue;
      out.push(new Date(t).toISOString());
    }
  }
  return out;
}

// ---------- formatting (used by the picker's copy text and the booking page) ----------

// Names Intl only gives as "GMT+9" in every English locale.
const ZONE_NAMES: Record<string, [string, string?]> = {
  "Asia/Tokyo": ["JST"],
  "Asia/Seoul": ["KST"],
  "Asia/Shanghai": ["CST"],
  "Asia/Hong_Kong": ["HKT"],
  "Asia/Taipei": ["CST"],
  "Asia/Kathmandu": ["NPT"],
  "Asia/Katmandu": ["NPT"],
  "Asia/Dubai": ["GST"],
  "Asia/Karachi": ["PKT"],
  "Asia/Dhaka": ["BST"],
  "Asia/Jakarta": ["WIB"],
  "Asia/Bangkok": ["ICT"],
  "Asia/Manila": ["PHT"],
  "Asia/Riyadh": ["AST"],
  "Africa/Lagos": ["WAT"],
  "Africa/Nairobi": ["EAT"],
  "Africa/Johannesburg": ["SAST"],
  "Africa/Cairo": ["EET", "EEST"],
  "America/Sao_Paulo": ["BRT"],
  "America/Argentina/Buenos_Aires": ["ART"],
  "America/Bogota": ["COT"],
  "America/Lima": ["PET"],
  "America/Mexico_City": ["CST"],
  "Pacific/Chatham": ["CHAST", "CHADT"],
  "Europe/Istanbul": ["TRT"],
  "Europe/Moscow": ["MSK"],
};

export function tzAbbr(tz: string, at = new Date()) {
  const known = ZONE_NAMES[tz];
  if (known) {
    if (!known[1]) return known[0];
    const jan = new Date(Date.UTC(at.getUTCFullYear(), 0, 1));
    const offNow = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).format(at).split(" ").pop();
    const offJan = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).format(jan).split(" ").pop();
    // southern hemisphere zones (Chatham) have summer time in January
    const southern = tz.startsWith("Pacific/");
    return (offNow === offJan) !== southern ? known[0] : known[1];
  }
  // en-US only knows US abbreviations; other locales know their own (IST, BST, AEDT...).
  for (const loc of ["en-US", "en-IN", "en-GB", "en-AU", "en-SG"]) {
    try {
      const part = new Intl.DateTimeFormat(loc, { timeZone: tz, timeZoneName: "short" })
        .formatToParts(at)
        .find((p) => p.type === "timeZoneName")?.value;
      if (part && /^[A-Z]{2,5}$/.test(part) && !(part === "GMT" && !/London|Dublin|Lisbon|Reykjavik|GMT|UTC|Accra|Abidjan/.test(tz))) return part;
    } catch {
      return tz;
    }
  }
  const off = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value;
  return off || tz;
}

export function fmtTime(iso: string | number, tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso)).replace(":00", "");
}

export function fmtDay(iso: string | number, tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
}

export function dayKey(iso: string | number, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** "10 AM - 12 PM" style range, dropping the repeated AM/PM. */
export function fmtRange(a: string | number, b: string | number, tz: string) {
  const s = fmtTime(a, tz);
  const e = fmtTime(b, tz);
  const sm = s.slice(-2);
  return e.endsWith(sm) ? `${s.slice(0, -3)} - ${e}` : `${s} - ${e}`;
}

/** Windows grouped by day in a time zone. A window that crosses midnight is split. */
export function windowsByDay(windows: Window[], tz: string) {
  const days = new Map<string, { label: string; ranges: [number, number][] }>();
  for (const w of mergeWindows(windows)) {
    let a = Date.parse(w.start);
    const b = Date.parse(w.end);
    while (a < b) {
      const key = dayKey(a, tz);
      let cut = a + 60000;
      while (cut < b && dayKey(cut, tz) === key) cut = Math.min(b, cut + 15 * 60000);
      if (dayKey(cut, tz) !== key) {
        // back up to the exact midnight
        let lo = cut - 15 * 60000, hi = cut;
        while (hi - lo > 60000) {
          const mid = lo + Math.floor((hi - lo) / 120000) * 60000;
          if (dayKey(mid, tz) === key) lo = mid;
          else hi = mid;
        }
        cut = hi;
      }
      const d = days.get(key) || { label: fmtDay(a, tz), ranges: [] };
      d.ranges.push([a, Math.min(cut, b)]);
      days.set(key, d);
      a = Math.min(cut, b);
    }
  }
  return Array.from(days.entries()).sort(([x], [y]) => x.localeCompare(y)).map(([, v]) => v);
}

/** Short time like "10am" or "10:30am", lowercase like Vimcal's text. */
export function fmtShort(iso: string | number, tz: string) {
  // some browsers put a narrow no-break space before AM/PM
  return fmtTime(iso, tz).replace(/[\s\u202f]AM/, "am").replace(/[\s\u202f]PM/, "pm");
}

function shortZone(tz: string, at: number) {
  return tzAbbr(tz, new Date(at));
}

/** Shared by the plain and HTML messages: zones without duplicates, days, and one line per window. */
function offerLines(windows: Window[], tzs: string[], duration?: number) {
  // Drop windows too short to hold a meeting: a guest could never book them.
  const ws = mergeWindows(windows).filter((w) => !duration || Date.parse(w.end) - Date.parse(w.start) >= duration * 60000);
  const first = ws.length ? Date.parse(ws[0].start) : Date.now();
  // Paris + Berlin would print "(CET/CET)": keep one zone per label.
  const seen = new Set<string>();
  const zs = tzs.filter((z) => {
    const l = shortZone(z, first);
    return seen.has(l) ? false : (seen.add(l), true);
  });
  const [main, ...extra] = zs;
  const header = zs.map((z) => shortZone(z, first)).join("/");
  const days = windowsByDay(ws, main).map((d) => ({
    label: d.label,
    ranges: d.ranges.map(([a, b]) => {
      const allDay = b - a >= 23 * 3600000;
      const parts = [`${allDay ? "All day" : `${fmtShort(a, main)} - ${fmtShort(b, main)}`}${extra.length ? ` (${shortZone(main, a)})` : ""}`];
      for (const z of extra) {
        // name the weekday when it isn't the same day as the heading: "Wed 7:30pm - 9:30pm (PST)"
        const home = dayKey(a, main);
        const sd = dayKey(a, z), ed = dayKey(b - 1, z);
        const wd = (t: number) => new Intl.DateTimeFormat("en-US", { timeZone: z, weekday: "short" }).format(new Date(t)) + " ";
        const from = (sd !== home ? wd(a) : "") + fmtShort(a, z);
        const to = (ed !== sd ? wd(b - 1) : "") + fmtShort(b, z);
        parts.push(`${from} - ${to} (${shortZone(z, a)})`);
      }
      return { a, b, line: parts.join(" / ") };
    }),
  }));
  return { header, days };
}

/** The copy-paste message, Vimcal style: one bullet per window, every extra zone on the same line. */
export function offerText(windows: Window[], tzs: string[], link?: string, duration?: number) {
  const { header, days } = offerLines(windows, tzs, duration);
  const what = duration ? `for a ${fmtDuration(duration)} call` : "for you";
  const lines = [`Do any of these times (${header}) work ${what}?${link ? " If it's easier, you can pick one here to book:" : ""}`];
  if (link) lines.push(link);
  for (const d of days) {
    lines.push("", `${d.label}:`);
    for (const r of d.ranges) lines.push(`  • ${r.line}`);
  }
  return lines.join("\n");
}

const escHtml = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Booking link for one window: opens the page with just those times. */
export function windowLink(link: string, a: number, b: number) {
  const q = `from=${encodeURIComponent(new Date(a).toISOString())}&to=${encodeURIComponent(new Date(b).toISOString())}`;
  return `${link}${link.includes("?") ? "&" : "?"}${q}`;
}

/** Same message as offerText, as HTML where every time is a one-click booking link. */
export function offerHtml(windows: Window[], tzs: string[], link: string, duration?: number) {
  const { header, days } = offerLines(windows, tzs, duration);
  const what = duration ? `for a ${fmtDuration(duration)} call` : "for you";
  const out = [`<div>Do any of these times (${escHtml(header)}) work ${what}? Click a time to book it, or <a href="${escHtml(link)}">see all times</a>.</div>`];
  for (const d of days) {
    out.push(`<div><br></div><div><b>${escHtml(d.label)}:</b></div><ul style="margin:0;padding-left:20px">`);
    for (const r of d.ranges) out.push(`<li><a href="${escHtml(windowLink(link, r.a, r.b))}">${escHtml(r.line)}</a></li>`);
    out.push("</ul>");
  }
  return out.join("");
}


export function fmtDuration(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} hr ${m} min` : h === 1 ? "1 hour" : `${h} hours`;
}

/**
 * Hour labels for an extra time zone column on the grid (Vimcal shows other zones beside the
 * calendar). One label per local hour of `day` (local midnight, ms). Where the zone's date differs
 * from the local day, the label is prefixed with its weekday at the first hour of that new date.
 */
export function zoneGutter(day: number, tz: string): string[] {
  const out: string[] = [];
  let prevKey = "";
  for (let h = 0; h < 24; h++) {
    const d = new Date(day);
    d.setHours(h, 0, 0, 0);
    const t = d.getTime();
    const key = dayKey(t, tz);
    const label = fmtShort(t, tz);
    out.push(prevKey && key !== prevKey ? `${new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(d)} ${label}` : label);
    prevKey = key;
  }
  return out;
}

export const MAX_GUESTS = 5;
const GUEST_EMAIL = /^[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;]+$/;
/** "a@x.com, b@y.com" (or an array) -> unique valid emails, minus the main one. null if any is invalid. */
export function parseGuests(raw: unknown, main: string): string[] | null {
  const list = (Array.isArray(raw) ? raw.map(String) : String(raw || "").split(/[\s,;]+/)).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (list.some((x) => x.length > 120 || !GUEST_EMAIL.test(x))) return null;
  return Array.from(new Set(list)).filter((x) => x !== main.trim().toLowerCase());
}

// Google Calendar access for the slots tool, with plain fetch (no googleapis package).
// One owner account. The refresh token is saved in private storage by /slots/oauth.
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET. Local demo (SLOTS_DEMO=1) fakes a calendar.
import { listKeys, readJSON, writeJSON } from "./store";
import { defaultHoldTitle, type Offer } from "./offers";
import { zonedTime } from "./personal";

const DEMO = process.env.SLOTS_DEMO === "1";
const API = "https://www.googleapis.com/calendar/v3";
export const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
];

type Tokens = { refresh_token: string; email?: string; access_token?: string; expires_at?: number };

export type CalEvent = {
  id: string;
  title: string;
  start: string; // ISO instant
  end: string;
  allDay: boolean;
  busy: boolean; // counts as busy (opaque, not declined)
  holdFor?: string; // offer id, when this is a hold we created
  link?: string;
  color?: string; // Google colorId, if the event has its own color
  external?: boolean; // someone outside your company is on it (organizer or a guest)
};

/** Domains that count as "internal": your own account's domain, plus SLOTS_INTERNAL_DOMAINS (comma list). */
function internalDomains(selfEmail?: string) {
  const extra = (process.env.SLOTS_INTERNAL_DOMAINS || "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
  const own = selfEmail?.split("@")[1]?.toLowerCase();
  return new Set([...(own ? [own] : []), ...extra]);
}
const domainOf = (email?: string) => (email || "").split("@")[1]?.toLowerCase() || "";

// Google only accepts the exact redirect registered on the OAuth client, so production always
// can be pinned with SLOTS_ORIGIN (e.g. https://example.com) so www and preview URLs still work.
export function redirectUri(origin: string) {
  const base = (process.env.SLOTS_ORIGIN || origin).replace(/\/$/, "");
  return `${base}/slots/oauth`;
}

export function authUrl(origin: string, state: string) {
  const p = new URLSearchParams({
    client_id: (process.env.GOOGLE_CLIENT_ID || "").trim(),
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function exchangeCode(origin: string, code: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: (process.env.GOOGLE_CLIENT_ID || "").trim(),
      client_secret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  const j = await res.json();
  if (!res.ok || !j.refresh_token) throw new Error(j.error_description || j.error || "No refresh token from Google");
  let email: string | undefined;
  if (j.id_token) {
    try {
      email = JSON.parse(Buffer.from(j.id_token.split(".")[1], "base64url").toString()).email;
    } catch {}
  }
  const t: Tokens = {
    refresh_token: j.refresh_token,
    email,
    access_token: j.access_token,
    expires_at: Date.now() + (j.expires_in - 60) * 1000,
  };
  await writeJSON("google.json", t);
  return t;
}

export async function connection(): Promise<{ connected: boolean; email?: string }> {
  if (DEMO) return { connected: true, email: "demo@example.com" };
  const t = await readJSON<Tokens>("google.json");
  return { connected: !!t?.data.refresh_token, email: t?.data.email };
}

async function accessToken(): Promise<string> {
  const stored = await readJSON<Tokens>("google.json");
  if (!stored) throw new Error("Google Calendar is not connected");
  const t = stored.data;
  if (t.access_token && t.expires_at && t.expires_at > Date.now()) return t.access_token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: (process.env.GOOGLE_CLIENT_ID || "").trim(),
      client_secret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
      refresh_token: t.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(`Google token refresh failed: ${j.error_description || j.error}. Reconnect at /slots.`);
  t.access_token = j.access_token;
  t.expires_at = Date.now() + (j.expires_in - 60) * 1000;
  await writeJSON("google.json", t);
  return t.access_token!;
}

async function gcal(pathAndQuery: string, init: RequestInit = {}) {
  const token = await accessToken();
  const res = await fetch(`${API}${pathAndQuery}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) },
    cache: "no-store",
  });
  if (res.status === 204 || res.status === 410) return null;
  const j = await res.json();
  if (!res.ok) throw new Error(`Google Calendar: ${j.error?.message || res.status}`);
  return j;
}

/** Events on the primary calendar between two instants. */
export async function listEvents(timeMin: string, timeMax: string, demoViewer?: string): Promise<CalEvent[]> {
  if (DEMO) return demoEvents(timeMin, timeMax, demoViewer);
  const out: CalEvent[] = [];
  let pageToken: string | undefined;
  do {
    const q = new URLSearchParams({
      timeMin,
      timeMax,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "2500",
      ...(pageToken ? { pageToken } : {}),
    });
    const j = await gcal(`/calendars/primary/events?${q}`);
    for (const e of j.items || []) {
      if (e.status === "cancelled") continue;
      const allDay = !!e.start?.date;
      type Person = { email?: string; self?: boolean; resource?: boolean; responseStatus?: string };
      const people: Person[] = e.attendees || [];
      const self = people.find((a) => a.self);
      const declined = self?.responseStatus === "declined";
      const selfEmail = self?.email || (e.organizer?.self ? e.organizer.email : undefined) || (e.creator?.self ? e.creator.email : undefined);
      const internal = internalDomains(selfEmail);
      const others = [...people.filter((a) => !a.self && !a.resource), ...(e.organizer && !e.organizer.self ? [e.organizer as Person] : [])];
      const external = internal.size > 0 && others.some((a) => a.email && !a.email.endsWith("calendar.google.com") && !internal.has(domainOf(a.email)));
      out.push({
        id: e.id,
        title: e.summary || "(busy)",
        start: allDay ? `${e.start.date}T00:00:00` : e.start.dateTime,
        end: allDay ? `${e.end.date}T00:00:00` : e.end.dateTime,
        allDay,
        busy: e.eventType === "outOfOffice" || (e.transparency !== "transparent" && !declined && e.eventType !== "workingLocation"),
        holdFor: e.extendedProperties?.private?.slotsHold || undefined,
        link: e.htmlLink,
        color: e.colorId || undefined,
        external,
      });
    }
    pageToken = j.nextPageToken;
  } while (pageToken);
  return out;
}

/** Busy intervals (ms) for the public page. Holds for `ignoreOffer` don't count. */
export async function busyIntervals(timeMin: string, timeMax: string, ignoreOffer?: string) {
  return (await calendarState(timeMin, timeMax, ignoreOffer)).busy;
}

/** Busy intervals plus the ids of every event on the calendar in the range (to spot deleted bookings). */
export async function calendarState(timeMin: string, timeMax: string, ignoreOffer?: string, conflicts: "check" | "ignore" | "internal" = "check") {
  const listedAt = Date.now();
  const events = await listEvents(timeMin, timeMax);
  return {
    listedAt,
    ids: new Set(events.map((e) => e.id)),
    busy: events
      .filter((e) => e.busy && !e.allDay && !(ignoreOffer && e.holdFor === ignoreOffer))
      // ignore: nothing on the calendar blocks this link; internal: only meetings with outside people do
      .filter((e) => conflicts === "check" || (conflicts === "internal" && e.external))
      .map((e) => [Date.parse(e.start), Date.parse(e.end)] as [number, number]),
  };
}

/** For the owner's lists: mark upcoming bookings whose calendar event is gone. Never throws. */
export async function markGone(bookings: { start: string; end: string; eventId: string; at: string; gone?: boolean }[]) {
  const up = bookings.filter((b) => b.eventId && Date.parse(b.end) > Date.now());
  if (!up.length) return;
  try {
    const min = new Date(Math.min(...up.map((b) => Date.parse(b.start)))).toISOString();
    const max = new Date(Math.max(...up.map((b) => Date.parse(b.end)))).toISOString();
    const ids = new Set((await listEvents(min, max)).map((e) => e.id));
    for (const b of up) if (!ids.has(b.eventId)) b.gone = true;
  } catch {}
}

export async function createEvent(body: Record<string, unknown>, opts: { meet: boolean; notify: boolean; demoOwner?: string }) {
  if (DEMO) {
    const id = "demo" + Math.random().toString(36).slice(2, 8);
    // hosted demo: remember which visitor's link this belongs to, so only they see it on their grid
    let owner = opts.demoOwner;
    const offerId = (body.extendedProperties as { private?: { slotsOffer?: string } } | undefined)?.private?.slotsOffer;
    if (owner === undefined && offerId) owner = (await readJSON<{ demoOwner?: string }>(`offers/${offerId}.json`))?.data.demoOwner;
    demoStore.push({ id, body, owner });
    if (demoStore.length > 500) demoStore.splice(0, demoStore.length - 500);
    return { id, hangoutLink: opts.meet ? "https://meet.google.com/demo-demo-demo" : undefined, htmlLink: "#" };
  }
  const q = new URLSearchParams({ sendUpdates: opts.notify ? "all" : "none", conferenceDataVersion: "1" });
  if (opts.meet) {
    body.conferenceData = {
      createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } },
    };
  }
  let ev = await gcal(`/calendars/primary/events?${q}`, { method: "POST", body: JSON.stringify(body) });
  // Meet links are made asynchronously; fetch again briefly if it isn't there yet.
  for (let i = 0; opts.meet && ev && !ev.hangoutLink && i < 3; i++) {
    await new Promise((r) => setTimeout(r, 700));
    ev = (await gcal(`/calendars/primary/events/${encodeURIComponent(ev.id)}`)) || ev;
  }
  return ev;
}

export async function deleteEvent(id: string) {
  if (DEMO) {
    const i = demoStore.findIndex((e) => e.id === id);
    if (i >= 0) demoStore.splice(i, 1);
    return;
  }
  try {
    await gcal(`/calendars/primary/events/${encodeURIComponent(id)}?sendUpdates=none`, { method: "DELETE" });
  } catch {
    // already gone
  }
}

// ---------- demo calendar ----------
const g = globalThis as unknown as { __slotsDemo?: { id: string; body: Record<string, unknown>; owner?: string }[] };
const demoStore = (g.__slotsDemo ||= []);

async function demoEvents(timeMin: string, timeMax: string, viewer?: string): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  const day0 = new Date(timeMin);
  day0.setHours(0, 0, 0, 0);
  const names = ["Team standup", "Investor call", "1:1 with Alex", "Design review", "Lunch", "Focus time"];
  for (let d = new Date(day0); d < new Date(timeMax); d.setDate(d.getDate() + 1)) {
    const dow = d.getDay();
    if (dow === 0 || dow === 6) continue;
    const seed = d.getDate();
    const add = (h: number, m: number, mins: number, title: string, busy = true) => {
      // SLOTS_DEMO_TZ pins the fake workday to one zone (the hosted demo's server runs in UTC)
      const tz = process.env.SLOTS_DEMO_TZ;
      const s = tz ? new Date(zonedTime(tz, d.getFullYear(), d.getMonth() + 1, d.getDate(), h, m)) : new Date(d);
      if (!tz) s.setHours(h, m, 0, 0);
      out.push({ id: `d${s.getTime()}${title.length}`, title, start: s.toISOString(), end: new Date(s.getTime() + mins * 60000).toISOString(), allDay: false, busy, external: title === "Investor call" });
    };
    add(9, 30, 30, names[0]);
    add(11 + (seed % 3), 0, 60, names[1 + (seed % 3)]);
    add(13, 0, 60, names[4], seed % 2 === 0);
    if (seed % 2) add(16, 0, 90, names[5]);
  }
  if (process.env.SLOTS_PUBLIC_DEMO === "1") {
    // hosted demo: several server copies, so build this visitor's bookings and holds from storage
    if (!viewer) return out.filter((e) => e.end > timeMin && e.start < timeMax);
    const offers = (await Promise.all((await listKeys("offers/")).map((k) => readJSON<Offer>(k)))).flatMap((r) => (r && r.data.demoOwner === viewer ? [r.data] : []));
    for (const o of offers) {
      for (const b of o.bookings) {
        out.push({ id: b.eventId, title: o.title.replace(/\{name\}/g, () => b.name), start: b.start, end: b.end, allDay: false, busy: true, external: true });
      }
      if (o.holds && o.status === "open") {
        o.windows.forEach((w, i) => out.push({ id: `hold-${o.id}-${i}`, title: o.holdTitle || defaultHoldTitle(o.title), start: w.start, end: w.end, allDay: false, busy: true, holdFor: o.id, color: o.holdColor }));
      }
    }
    return out.filter((e) => e.end > timeMin && e.start < timeMax);
  }
  for (const e of demoStore) {
    const b = e.body as { summary?: string; colorId?: string; attendees?: unknown[]; start: { dateTime: string }; end: { dateTime: string }; extendedProperties?: { private?: { slotsHold?: string } } };
    out.push({
      id: e.id,
      title: b.summary || "Event",
      start: b.start.dateTime,
      end: b.end.dateTime,
      allDay: false,
      busy: true,
      holdFor: b.extendedProperties?.private?.slotsHold,
      color: b.colorId,
      external: !!b.attendees?.length,
    });
  }
  return out.filter((e) => e.end > timeMin && e.start < timeMax);
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DemoBanner from "../../components/DemoBanner";
import { findTimes, workdays } from "../../lib/slots/find";
import { defaultHoldTitle, EVENT_COLORS, fmtDay, fmtDuration, fmtRange, fmtTime, mergeWindows, offerHtml, offerText, tzAbbr, zoneGutter, type Conflicts, type Offer, type Window } from "../../lib/slots/offers";
import PersonalPanel from "./PersonalPanel";
import s from "./slots.module.css";

type CalEvent = { id: string; title: string; start: string; end: string; allDay: boolean; busy: boolean; holdFor?: string; color?: string; external?: boolean };
const MAX_ZONES = 6;
// Old zone names some browsers still use, shown with today's city name.
const CITY_NAMES: Record<string, string> = { Calcutta: "Kolkata", Katmandu: "Kathmandu", Saigon: "Ho Chi Minh", Rangoon: "Yangon", Kiev: "Kyiv", Godthab: "Nuuk", Ulaanbaatar: "Ulaanbaatar" };
const cityOf = (z: string) => {
  const c = z.split("/").pop()!.replace(/_/g, " ");
  return CITY_NAMES[c] || c;
}; // your zone plus 5 more, like Vimcal

const HOUR = 48; // px per hour
const PPM = HOUR / 60;
const SNAP = 15; // minutes
const DURATIONS = [15, 30, 45, 60, 90];
const PLACEHOLDER = "[booking link]";
const COMMON_TZ = [
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function mondayOf(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const minsInto = (t: number, day: Date) => (t - day.getTime()) / 60000;

/** Put overlapping events side by side. */
function lanes<T extends { a: number; b: number }>(items: T[]) {
  const sorted = [...items].sort((x, y) => x.a - y.a || y.b - x.b);
  const out: (T & { lane: number; of: number })[] = [];
  let cluster: (T & { lane: number; of: number })[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const n = Math.max(1, ...cluster.map((c) => c.lane + 1));
    cluster.forEach((c) => (c.of = n));
    out.push(...cluster);
    cluster = [];
  };
  for (const it of sorted) {
    if (it.a >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    const used = new Set(cluster.filter((c) => c.b > it.a).map((c) => c.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    cluster.push({ ...it, lane, of: 1 });
    clusterEnd = Math.max(clusterEnd, it.b);
  }
  flush();
  return out;
}

export default function Picker({ googleReady, defaultTitle, demo = false }: { googleReady: boolean; defaultTitle: string; demo?: boolean }) {
  const myTz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [conn, setConn] = useState<{ connected: boolean; email?: string; error?: string } | null>(null);
  const [windows, setWindows] = useState<Window[]>([]);
  const [drag, setDrag] = useState<{ day: number; a: number; b: number } | null>(null);
  const [duration, setDuration] = useState(30);
  const [title, setTitle] = useState(defaultTitle);
  const [tzs, setTzs] = useState<string[]>([]);
  const [holds, setHolds] = useState(false);
  const [multi, setMulti] = useState(false);
  const [tab, setTab] = useState<"share" | "personal">("share");
  const [text, setText] = useState("");
  const [edited, setEdited] = useState(false);
  const [made, setMade] = useState<{ sig: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [tzInput, setTzInput] = useState("");
  const [holdTitle, setHoldTitle] = useState("");
  const [holdColor, setHoldColor] = useState("5");
  const [conflicts, setConflicts] = useState<Conflicts>("check");
  const [findDays, setFindDays] = useState(5);
  const [findFrom, setFindFrom] = useState("10:00");
  const [findTo, setFindTo] = useState("18:00");
  const [finding, setFinding] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ offer: Offer; start: string; name: string; email: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const allZones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone");
    } catch {
      return COMMON_TZ;
    }
  }, []);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setTzs([myTz]);
    setMounted(true);
  }, [myTz]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2200);
  };

  // ---- data ----
  const loadEvents = useCallback(async () => {
    const r = await fetch(`/slots/api/events?start=${encodeURIComponent(week.toISOString())}&end=${encodeURIComponent(addDays(week, 7).toISOString())}`);
    const j = await r.json().catch(() => ({ connected: false, events: [] }));
    setConn({ connected: j.connected, email: j.email, error: j.error });
    setEvents(j.events || []);
  }, [week]);
  const loadOffers = useCallback(async () => {
    const r = await fetch("/slots/api/offers");
    if (r.ok) setOffers((await r.json()).offers);
  }, []);
  useEffect(() => {
    loadEvents();
  }, [loadEvents]);
  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  // Scroll to 8am on first load.
  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 8 * HOUR - 8;
  }, [mounted]);

  // ---- keyboard: arrows change week, T today, Esc clears ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.metaKey || e.ctrlKey) return;
      if (e.key === "ArrowRight") setWeek((w) => addDays(w, 7));
      else if (e.key === "ArrowLeft") setWeek((w) => addDays(w, -7));
      else if (e.key.toLowerCase() === "t") setWeek(mondayOf(new Date()));
      else if (e.key === "Escape") setWindows([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- text ----
  const sig = JSON.stringify([windows, duration, title, holds, multi, holdTitle, holdColor, conflicts]);
  const link = made?.sig === sig ? made.url : PLACEHOLDER;
  useEffect(() => {
    if (!edited) setText(windows.length ? offerText(windows, tzs, link, duration) : "");
  }, [windows, tzs, link, duration, edited]);
  useEffect(() => {
    if (!windows.length) setEdited(false);
  }, [windows.length]);

  // ---- dragging ----
  const yToMin = (clientY: number, col: HTMLElement) => {
    const rect = col.getBoundingClientRect();
    const m = (clientY - rect.top) / PPM;
    return Math.max(0, Math.min(24 * 60, Math.round(m / SNAP) * SNAP));
  };
  const onDown = (e: React.PointerEvent<HTMLDivElement>, dayIdx: number) => {
    if (e.button !== 0) return;
    const col = e.currentTarget;
    const startMin = Math.floor(((e.clientY - col.getBoundingClientRect().top) / PPM) / SNAP) * SNAP;
    let cur = { day: dayIdx, a: startMin, b: startMin + SNAP };
    let moved = false;
    setDrag(cur);
    const move = (ev: PointerEvent) => {
      const m = yToMin(ev.clientY, col);
      moved = true;
      cur = m >= startMin + SNAP ? { day: dayIdx, a: startMin, b: m } : { day: dayIdx, a: Math.min(m, startMin), b: startMin + SNAP };
      setDrag(cur);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      let { a, b } = cur;
      if (!moved || b - a <= SNAP) b = a + duration; // a click offers one meeting-length slot
      const base = days[dayIdx].getTime();
      const w = { start: new Date(base + a * 60000).toISOString(), end: new Date(base + Math.min(b, 24 * 60) * 60000).toISOString() };
      if (Date.parse(w.end) <= Date.now()) return flash("That time is in the past");
      setWindows((ws) => mergeWindows([...ws, w]));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const removeWindow = (w: Window) => setWindows((ws) => ws.filter((x) => x !== w));

  // ---- actions ----
  async function ensureLink(): Promise<string | null> {
    if (made?.sig === sig) return made.url;
    if (!conn?.connected) {
      flash("Connect Google Calendar first");
      return null;
    }
    setBusy(true);
    try {
      const r = await fetch("/slots/api/offers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, duration, windows, ownerTz: myTz, holds, multi, holdTitle: holdTitle.trim() || undefined, holdColor, conflicts }),
      });
      if (!r.ok) {
        flash(await r.text());
        return null;
      }
      const { offer } = (await r.json()) as { offer: Offer };
      const url = `${location.origin}/meet/${offer.id}`;
      setMade({ sig, url });
      loadOffers();
      if (holds) loadEvents();
      return url;
    } finally {
      setBusy(false);
    }
  }
  async function copyText() {
    const link = ensureLink();
    const ready = link.then((url) => {
      if (!url) throw new Error("no link");
      return text.split(PLACEHOLDER).join(url);
    });
    // Unedited text also goes out as HTML where every time is a one-click booking link.
    const html = edited ? undefined : link.then((url) => offerHtml(windows, tzs, url!, duration));
    const out = await copyToClipboard(ready, html);
    if (out === null) return;
    if (edited) setText(out);
    const clash = windows.some((w) => events.some((e) => e.busy && !e.allDay && !e.holdFor && Date.parse(e.start) < Date.parse(w.end) && Date.parse(e.end) > Date.parse(w.start)));
    flash(
      !out
        ? "Link made. Copy the text from the box."
        : clash
          ? "Copied. Heads up: some times overlap events, guests won't see those"
          : out.includes("/meet/")
            ? "Text copied with a booking link"
            : "Text copied (the booking link was removed from it)",
    );
  }
  async function copyLink() {
    const ready = ensureLink().then((url) => {
      if (!url) throw new Error("no link");
      return url;
    });
    const out = await copyToClipboard(ready);
    if (out === null) return;
    flash(out ? "Link copied" : "Link made. Copy it from the box.");
  }
  async function cancelOffer(id: string) {
    await fetch(`/slots/api/offers?id=${id}`, { method: "DELETE" });
    loadOffers();
    loadEvents();
  }
  function reuse(o: Offer) {
    setWindows(mergeWindows(o.windows.filter((w) => Date.parse(w.end) > Date.now())));
    setDuration(o.duration);
    setTitle(o.title);
    setWeek(mondayOf(new Date(Math.max(Date.now(), Date.parse(o.windows[0].start)))));
  }
  // A longer meeting stretches any picked window that is now too short to hold one.
  function changeDuration(d: number) {
    setDuration(d);
    setWindows((ws) =>
      mergeWindows(ws.map((w) => (Date.parse(w.end) - Date.parse(w.start) < d * 60000 ? { ...w, end: new Date(Date.parse(w.start) + d * 60000).toISOString() } : w))),
    );
  }
  // "europe/london", "london", "new york" or "kolkata" all find the zone (Chrome lists some
  // zones under old names like Asia/Calcutta, so modern city names are matched too).
  function findZone(q: string) {
    const k = q.trim().toLowerCase().replace(/ /g, "_");
    if (k.length < 3) return "";
    const city = (z: string) => z.toLowerCase().split("/").pop()!;
    const kc = k.split("/").pop()!;
    const old = Object.entries(CITY_NAMES).find(([, now]) => now.toLowerCase().replace(/ /g, "_") === kc)?.[0].toLowerCase();
    return (
      allZones.find((z) => z.toLowerCase() === k) ||
      allZones.find((z) => city(z) === kc) ||
      (old && allZones.find((z) => city(z) === old)) ||
      ""
    );
  }
  function addTz(q: string) {
    const z = findZone(q);
    if (!z) return;
    if (tzs.includes(z)) {
      setTzInput("");
      return flash(`${cityOf(z)} is already in the list`);
    }
    setTzs((t) => [...t, z].slice(0, MAX_ZONES));
    setTzInput("");
  }

  // Fill in every free gap on the next few workdays, like Vimcal's Find times.
  async function autoFind() {
    const ds = workdays(findDays);
    const from = ds[0];
    const to = new Date(ds[ds.length - 1]);
    to.setDate(to.getDate() + 1);
    setFinding(true);
    try {
      const r = await fetch(`/slots/api/events?start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(to.toISOString())}`);
      const j = await r.json().catch(() => ({ events: [] }));
      if (!r.ok || j.error) return flash("Couldn't read your calendar. Try again.");
      const found = findTimes(j.events || [], { days: ds, from: findFrom, to: findTo, duration, conflicts });
      if (!found.length) return flash("No free time in those hours. Try more days or wider hours.");
      setWindows(mergeWindows(found));
      setEdited(false);
      setWeek(mondayOf(new Date(found[0].start)));
      flash(`Found ${found.length} open window${found.length > 1 ? "s" : ""}`);
    } finally {
      setFinding(false);
    }
  }
  // Click a hold on the calendar to book it yourself (when they reply by email instead).
  function openHold(e: CalEvent) {
    const o = offers.find((x) => x.id === e.holdFor);
    if (!o) return flash("That hold's link isn't in your Sent list");
    if (o.status !== "open") return flash("That link is already booked or cancelled");
    setTab("share");
    setConfirm({ offer: o, start: e.start, name: "", email: "" });
  }
  async function confirmHold(ev: React.FormEvent) {
    ev.preventDefault();
    if (!confirm) return;
    setConfirming(true);
    try {
      const r = await fetch("/slots/api/offers/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: confirm.offer.id, start: confirm.start, name: confirm.name, email: confirm.email }),
      });
      if (!r.ok) return flash(await r.text());
      flash(confirm.offer.multi ? "Booked. Invite sent." : "Booked. Invite sent and the other holds are cleared.");
      setConfirm(null);
      loadOffers();
      loadEvents();
    } finally {
      setConfirming(false);
    }
  }
  // Start times inside a sent link's windows, every 15 minutes.
  function holdStarts(o: Offer) {
    const out: string[] = [];
    for (const w of o.windows) {
      for (let t = Date.parse(w.start); t + o.duration * 60000 <= Date.parse(w.end); t += SNAP * 60000) {
        if (t > Date.now()) out.push(new Date(t).toISOString());
      }
    }
    return out;
  }
  const viewed = offers.find((o) => o.id === viewId);
  // Other zones get their own hour column left of yours, like Vimcal.
  const sideZones = tzs.filter((z) => z !== myTz);
  const cols = `${sideZones.map(() => "70px").join(" ")} 56px repeat(7, 1fr)`.trim();
  const midWeek = addDays(week, 3).getTime();

  const now = Date.now();
  const todayIdx = days.findIndex((d) => now >= d.getTime() && now < addDays(d, 1).getTime());
  const totalMins = windows.reduce((n, w) => n + (Date.parse(w.end) - Date.parse(w.start)) / 60000, 0);

  if (!mounted) return <div className={s.app} />;

  return (
    <div className={s.app}>
      {demo && <DemoBanner />}
      <header className={s.top}>
        <div className={s.brand}>OpenVimcal</div>
        <div className={s.nav}>
          <button onClick={() => setWeek(mondayOf(new Date()))}>Today</button>
          <button aria-label="Previous week" onClick={() => setWeek((w) => addDays(w, -7))}>‹</button>
          <button aria-label="Next week" onClick={() => setWeek((w) => addDays(w, 7))}>›</button>
          <span className={s.month}>
            {addDays(week, 3).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
          </span>
        </div>
        <div className={s.account}>
          {conn?.connected ? (
            <span title={conn.error || ""}>
              {conn.error ? "⚠ " : "● "}
              {conn.email || "Google connected"}
            </span>
          ) : googleReady ? (
            <a className={s.connect} href="/slots/connect">Connect Google Calendar</a>
          ) : (
            <span className={s.warn}>Google keys not set (see README)</span>
          )}
        </div>
      </header>

      <div className={s.body}>
        <section className={s.cal}>
          <div className={s.dayHeads} style={{ gridTemplateColumns: cols }}>
            {sideZones.map((z) => (
              <div key={z} className={`${s.gutterHead} ${s.sideHead}`} title={z.replace(/_/g, " ")}>
                {tzAbbr(z, new Date(midWeek))}
              </div>
            ))}
            <div className={s.gutterHead} title={myTz.replace(/_/g, " ")}>{tzAbbr(myTz, new Date(midWeek))}</div>
            {days.map((d, i) => (
              <div key={i} className={`${s.dayHead} ${i === todayIdx ? s.today : ""}`}>
                <span>{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
                <b>{d.getDate()}</b>
                <div className={s.allDay}>
                  {events
                    .filter((e) => e.allDay && e.start.slice(0, 10) <= dayIso(d) && e.end.slice(0, 10) > dayIso(d))
                    .map((e) => (
                      <div key={e.id} className={s.allDayEv} title={e.title}>{e.title}</div>
                    ))}
                </div>
              </div>
            ))}
          </div>
          <div className={s.grid} ref={gridRef} style={{ gridTemplateColumns: cols }}>
            {sideZones.map((z) => {
              // labels follow the week's Monday; a DST change mid-week shows from the next week
              const labels = zoneGutter(week.getTime(), z);
              return (
                <div key={z} className={`${s.gutter} ${s.sideGutter}`} data-zone={z}>
                  {labels.map((l, h) => (
                    <div key={h} className={s.hourLabel} style={{ top: h * HOUR }}>
                      {h === 0 ? "" : l}
                    </div>
                  ))}
                </div>
              );
            })}
            <div className={s.gutter}>
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className={s.hourLabel} style={{ top: h * HOUR }}>
                  {h === 0 ? "" : new Date(2000, 0, 1, h).toLocaleTimeString("en-US", { hour: "numeric" })}
                </div>
              ))}
            </div>
            {days.map((d, i) => {
              const dayStart = d.getTime();
              const dayEnd = addDays(d, 1).getTime();
              const evs = lanes(
                events
                  .filter((e) => !e.allDay && Date.parse(e.end) > dayStart && Date.parse(e.start) < dayEnd)
                  .map((e) => ({ ...e, a: Math.max(0, minsInto(Date.parse(e.start), d)), b: Math.min(1440, minsInto(Date.parse(e.end), d)) })),
              );
              const wins = windows
                .filter((w) => Date.parse(w.end) > dayStart && Date.parse(w.start) < dayEnd)
                .map((w) => ({ w, a: Math.max(0, minsInto(Date.parse(w.start), d)), b: Math.min(1440, minsInto(Date.parse(w.end), d)) }));
              const sent = (viewed?.windows || [])
                .filter((w) => Date.parse(w.end) > dayStart && Date.parse(w.start) < dayEnd)
                .map((w) => ({ w, a: Math.max(0, minsInto(Date.parse(w.start), d)), b: Math.min(1440, minsInto(Date.parse(w.end), d)) }));
              return (
                <div key={i} className={`${s.col} ${dayEnd <= now ? s.past : ""}`} onPointerDown={(e) => onDown(e, i)}>
                  {Array.from({ length: 24 }, (_, h) => (
                    <div key={h} className={s.hourLine} style={{ top: h * HOUR }} />
                  ))}
                  {i === todayIdx && <div className={s.nowLine} style={{ top: minsInto(now, d) * PPM }} />}
                  {sent.map(({ w, a, b }) => (
                    <div key={`v${w.start}`} className={s.sentWin} style={{ top: a * PPM, height: (b - a) * PPM - 2 }}>
                      Sent
                    </div>
                  ))}
                  {evs.map((e) => {
                    const c = e.color && EVENT_COLORS[e.color] ? EVENT_COLORS[e.color][1] : e.holdFor ? EVENT_COLORS["5"][1] : "";
                    return (
                    <div
                      key={e.id}
                      className={`${s.ev} ${e.holdFor ? s.hold : e.busy ? "" : s.free}`}
                      style={{
                        top: e.a * PPM,
                        height: Math.max(14, (e.b - e.a) * PPM - 2),
                        left: `${(e.lane / e.of) * 100}%`,
                        width: `${100 / e.of}%`,
                        ...(c ? { borderLeftColor: c, background: `${c}26` } : {}),
                      }}
                      title={`${e.title}\n${fmtRange(e.start, e.end, myTz)}${e.holdFor ? "\nClick to book this hold yourself" : ""}`}
                      onPointerDown={e.holdFor ? (x) => x.stopPropagation() : undefined}
                      onClick={e.holdFor ? () => openHold(e) : undefined}
                    >
                      <b>{e.title}</b>
                      {e.b - e.a >= 45 && <span>{fmtRange(e.start, e.end, myTz)}</span>}
                    </div>
                    );
                  })}
                  {wins.map(({ w, a, b }) => (
                    <div key={w.start} className={s.slot} style={{ top: a * PPM, height: (b - a) * PPM - 2 }}>
                      <span>{b - a < 45 ? `${fmtTime(w.start, myTz).replace(/ [AP]M/, "")} - ${fmtTime(w.end, myTz).replace(/ [AP]M/, "")}` : fmtRange(w.start, w.end, myTz)}</span>
                      <button
                        aria-label="Remove slot"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => removeWindow(w)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {drag?.day === i && (
                    <div className={`${s.slot} ${s.ghost}`} style={{ top: drag.a * PPM, height: (drag.b - drag.a) * PPM - 2 }} />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <aside className={s.panel}>
          <div className={s.tabs}>
            <button className={tab === "share" ? s.on : ""} onClick={() => setTab("share")}>
              Share times
            </button>
            <button className={tab === "personal" ? s.on : ""} onClick={() => setTab("personal")}>
              Personal link
            </button>
          </div>
          {tab === "personal" ? (
            <PersonalPanel myTz={myTz} flash={flash} copy={(t) => copyToClipboard(Promise.resolve(t))} />
          ) : (
          <>
          {confirm && (
            <form className={s.confirmCard} onSubmit={confirmHold}>
              <h2>Book a held time</h2>
              <p className={s.hint}>For when they reply by email. Sends the invite with a Meet link{confirm.offer.multi ? "" : " and clears the other holds"}.</p>
              <label className={s.label}>Time</label>
              <select className={s.text} value={confirm.start} onChange={(e) => setConfirm({ ...confirm, start: e.target.value })}>
                {(() => {
                  const st = holdStarts(confirm.offer);
                  return (st.includes(confirm.start) ? st : [confirm.start, ...st]).map((t) => (
                    <option key={t} value={t}>
                      {fmtDay(t, myTz)}, {fmtRange(t, Date.parse(t) + confirm.offer.duration * 60000, myTz)}
                    </option>
                  ));
                })()}
              </select>
              <label className={s.label}>Their name</label>
              <input className={s.text} required value={confirm.name} onChange={(e) => setConfirm({ ...confirm, name: e.target.value })} autoFocus />
              <label className={s.label}>Their email. To invite more people, separate emails with commas</label>
              <input className={s.text} required value={confirm.email} onChange={(e) => setConfirm({ ...confirm, email: e.target.value })} />
              <div className={s.actions}>
                <button className={s.primary} disabled={confirming}>
                  {confirming ? "Booking…" : "Book and send invite"}
                </button>
                <button type="button" onClick={() => setConfirm(null)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <h2>Share availability</h2>
          <p className={s.hint}>Drag on the calendar to offer times. Click once for a single {fmtDuration(duration)} slot. ← → change week, Esc clears.</p>

          <label className={s.label}>Meeting length</label>
          <div className={s.chips}>
            {DURATIONS.map((d) => (
              <button key={d} className={d === duration ? s.on : ""} onClick={() => changeDuration(d)}>
                {d < 60 ? `${d}m` : `${d / 60}h`}
              </button>
            ))}
          </div>

          <label className={s.label}>Find times</label>
          <div className={s.findRow}>
            <select value={findDays} onChange={(e) => setFindDays(Number(e.target.value))} aria-label="How many workdays">
              {[3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  Next {n} workdays
                </option>
              ))}
            </select>
            <input type="time" step={900} value={findFrom} onChange={(e) => setFindFrom(e.target.value)} aria-label="From" />
            <span>to</span>
            <input type="time" step={900} value={findTo} onChange={(e) => setFindTo(e.target.value)} aria-label="To" />
          </div>
          <div className={s.actions}>
            <button disabled={finding || !conn?.connected} onClick={autoFind}>
              {finding ? "Looking…" : "Fill in my free times"}
            </button>
          </div>

          <label className={s.label}>Time zones in the text</label>
          <div className={s.chips}>
            {tzs.map((z) => (
              <span key={z} className={`${s.tzChip} ${z === tzs[0] && tzs.length > 1 ? s.tzMain : ""}`} title={z === tzs[0] ? `${z.replace(/_/g, " ")}: the text leads with this zone` : `${z.replace(/_/g, " ")}: click to lead the text with this zone`}>
                <span className={s.tzName} onClick={() => setTzs((t) => [z, ...t.filter((x) => x !== z)])}>
                  {tzAbbr(z, new Date(windows[0]?.start || Date.now()))} <small>{cityOf(z)}</small>
                </span>
                {tzs.length > 1 && <button onClick={() => setTzs((t) => t.filter((x) => x !== z))}>×</button>}
              </span>
            ))}
            {tzs.length < MAX_ZONES && (
              <>
                <input
                  className={s.tzInput}
                  list="slots-tz"
                  placeholder="+ add zone"
                  value={tzInput}
                  onChange={(e) => {
                    setTzInput(e.target.value);
                    if (allZones.includes(e.target.value) || COMMON_TZ.includes(e.target.value)) addTz(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (findZone(tzInput)) addTz(tzInput);
                      else flash("No time zone called that. Try a city, like London.");
                    }
                  }}
                />
                <datalist id="slots-tz">
                  {[...COMMON_TZ, ...allZones.filter((z) => !COMMON_TZ.includes(z))].map((z) => (
                    <option key={z} value={z} />
                  ))}
                </datalist>
              </>
            )}
          </div>

          <div className={s.preview}>
            {windows.length ? (
              <>
                <textarea
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setEdited(true);
                  }}
                  rows={Math.min(16, text.split("\n").length + 1)}
                />
                <div className={s.meta}>
                  {windows.length} window{windows.length > 1 ? "s" : ""}, {fmtDuration(totalMins)} offered
                  {edited && (
                    <button className={s.linkBtn} onClick={() => setEdited(false)}>
                      reset text
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className={s.empty}>No times picked yet.</div>
            )}
          </div>

          <div className={s.actions}>
            <button className={s.primary} disabled={!windows.length || busy} onClick={copyText}>
              {busy ? "Making link…" : "Copy text"}
            </button>
            <button disabled={!windows.length || busy} onClick={copyLink}>
              Copy link
            </button>
            <button disabled={!windows.length} onClick={() => setWindows([])}>
              Clear
            </button>
          </div>

          <details className={s.more}>
            <summary>Options</summary>
            <label className={s.label}>Invite title ({"{name}"} becomes their name)</label>
            <input className={s.text} value={title} onChange={(e) => setTitle(e.target.value)} />
            <label className={s.check}>
              <input type="checkbox" checked={holds} onChange={(e) => setHolds(e.target.checked)} /> Put holds on my calendar until someone books
            </label>
            {holds && (
              <div className={s.holdOpts}>
                <input className={s.text} placeholder={defaultHoldTitle(title)} value={holdTitle} onChange={(e) => setHoldTitle(e.target.value)} aria-label="Hold title" />
                <div className={s.swatches}>
                  {Object.entries(EVENT_COLORS).map(([id, [name, hex]]) => (
                    <button
                      key={id}
                      type="button"
                      title={name}
                      aria-label={name}
                      className={id === holdColor ? s.swOn : ""}
                      style={{ background: hex }}
                      onClick={() => setHoldColor(id)}
                    />
                  ))}
                </div>
              </div>
            )}
            <label className={s.label}>When my calendar is busy</label>
            {([
              ["check", "Hide those times from guests"],
              ["internal", "Only hide meetings with outside people"],
              ["ignore", "Ignore my calendar, offer every picked time"],
            ] as [Conflicts, string][]).map(([v, l]) => (
              <label key={v} className={s.check}>
                <input type="radio" name="conflicts" checked={conflicts === v} onChange={() => setConflicts(v)} /> {l}
              </label>
            ))}
            <label className={s.check}>
              <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> Let more than one person book from this link
            </label>
          </details>

          <h3 className={s.recentHead}>Sent</h3>
          <div className={s.recent}>
            {offers.length === 0 && <div className={s.empty}>Links you copy show up here.</div>}
            {offers.map((o) => (
              <div key={o.id} className={s.offer}>
                <div className={s.offerTop}>
                  <span className={`${s.badge} ${s[o.status]}`}>{o.status === "open" ? "Open" : o.status === "booked" ? "Booked" : "Cancelled"}</span>
                  <span>
                    {fmtDuration(o.duration)} · {o.windows.length} window{o.windows.length > 1 ? "s" : ""} · from {fmtDay(o.windows[0].start, myTz)}
                  </span>
                </div>
                {o.bookings.map((b, i) => (
                  <div key={`${b.at}${i}`} className={`${s.booking} ${b.gone ? s.gone : ""}`}>
                    {b.name} ({b.email}{b.guests?.length ? ` + ${b.guests.length} guest${b.guests.length > 1 ? "s" : ""}` : ""}), {fmtDay(b.start, myTz)} {fmtRange(b.start, b.end, myTz)}
                    {b.gone && <span className={s.goneNote}> · removed from your calendar</span>}
                  </div>
                ))}
                <div className={s.offerBtns}>
                  <button
                    onClick={async () => {
                      const ok = await copyToClipboard(Promise.resolve(`${location.origin}/meet/${o.id}`));
                      flash(ok ? "Link copied" : `${location.origin}/meet/${o.id}`);
                    }}
                  >
                    Copy link
                  </button>
                  <button
                    className={viewId === o.id ? s.viewOn : ""}
                    onClick={() => {
                      if (viewId === o.id) return setViewId(null);
                      setViewId(o.id);
                      setWeek(mondayOf(new Date(o.windows[0].start)));
                    }}
                  >
                    {viewId === o.id ? "Hide" : "View"}
                  </button>
                  <button onClick={() => reuse(o)}>Reuse times</button>
                  {o.status === "open" && <button onClick={() => cancelOffer(o.id)}>Cancel</button>}
                  <a href={`/meet/${o.id}`} target="_blank" rel="noreferrer">
                    Open
                  </a>
                </div>
              </div>
            ))}
          </div>
          </>
          )}
        </aside>
      </div>
      {toast && <div className={s.toast}>{toast}</div>}
    </div>
  );
}

/**
 * Copy text that may still be loading. ClipboardItem with a promise keeps the click's permission
 * in Safari while the link is being made. Returns the text, "" if copying failed, or null if the
 * text itself failed.
 */
async function copyToClipboard(textPromise: Promise<string>, htmlPromise?: Promise<string>): Promise<string | null> {
  let text: string;
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      const blob = textPromise.then((t) => new Blob([t], { type: "text/plain" }));
      const items: Record<string, Promise<Blob>> = { "text/plain": blob };
      if (htmlPromise) items["text/html"] = htmlPromise.then((h) => new Blob([h], { type: "text/html" }));
      await navigator.clipboard.write([new ClipboardItem(items)]);
      return await textPromise;
    }
  } catch {}
  try {
    text = await textPromise;
  } catch {
    return null;
  }
  try {
    await navigator.clipboard.writeText(text);
    return text;
  } catch {}
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  return ok ? text : "";
}

function dayIso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

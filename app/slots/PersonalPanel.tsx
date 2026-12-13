"use client";

import { useEffect, useState } from "react";
import { fmtDay, fmtDuration, fmtRange } from "../../lib/slots/offers";
import { WEEKDAYS, tzOffset, type Personal, type Weekday } from "../../lib/slots/personal";
import s from "./slots.module.css";

const DAY_LABEL: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const DURATIONS = [15, 30, 45, 60];
const NOTICE = [
  [0, "None"],
  [60, "1 hour"],
  [240, "4 hours"],
  [720, "12 hours"],
  [1440, "1 day"],
  [2880, "2 days"],
] as const;

/** Settings for the always-on personal booking link (Vimcal "Personal Links"). */
export default function PersonalPanel({ myTz, flash, copy }: { myTz: string; flash: (m: string) => void; copy: (t: string) => Promise<string | null> }) {
  const [p, setP] = useState<Personal | null>(null);
  const [saved, setSaved] = useState<string>("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/slots/api/personal")
      .then((r) => r.json())
      .then((j) => {
        setP(j.personal);
        setSaved(JSON.stringify(j.personal));
      });
  }, []);

  if (!p) return <div className={s.empty}>Loading…</div>;
  const dirty = JSON.stringify(p) !== saved;
  const path = `/meet/${p.slug}`;
  const url = typeof location !== "undefined" ? `${location.origin}${path}` : path;
  const set = (patch: Partial<Personal>) => setP({ ...p, ...patch });
  const setDay = (d: Weekday, ranges: [string, string][]) => set({ hours: { ...p.hours, [d]: ranges } });

  async function save(patch: Partial<Personal> = {}) {
    setSaving(true);
    try {
      const next = { ...p!, ...patch };
      const r = await fetch("/slots/api/personal", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
      if (!r.ok) return flash((await r.text()) || "Could not save");
      const j = await r.json();
      setP(j.personal);
      setSaved(JSON.stringify(j.personal));
      flash("Saved");
    } finally {
      setSaving(false);
    }
  }

  const upcoming = p.bookings.filter((b) => Date.parse(b.end) > Date.now()).sort((a, b) => a.start.localeCompare(b.start));

  return (
    <div>
      <h2>Personal link</h2>
      <p className={s.hint}>One link that always shows your open time inside working hours. Busy events, buffers and notice are handled for you.</p>

      <label className={s.check}>
        <input type="checkbox" checked={p.enabled} onChange={(e) => save({ enabled: e.target.checked })} disabled={saving} />
        <b>{p.enabled ? "Link is on" : "Link is off"}</b>
      </label>

      <div className={s.linkRow}>
        <span className={s.linkText}>{url.replace(/^https?:\/\//, "")}</span>
        <button
          disabled={!p.enabled || dirty}
          onClick={async () => {
            const ok = await copy(url);
            flash(ok ? "Link copied" : url);
          }}
        >
          Copy
        </button>
        <a className={p.enabled && !dirty ? "" : s.disabledLink} href={p.enabled ? path : undefined} target="_blank" rel="noreferrer">
          Open
        </a>
      </div>

      <label className={s.label}>Meeting length</label>
      <div className={s.chips}>
        {DURATIONS.map((d) => (
          <button key={d} className={d === p.duration ? s.on : ""} onClick={() => set({ duration: d })}>
            {d < 60 ? `${d}m` : `${d / 60}h`}
          </button>
        ))}
      </div>

      <label className={s.label}>Working hours ({p.tz.replace(/_/g, " ")})</label>
      {/* Asia/Calcutta and Asia/Kolkata are the same clock: only offer a switch that changes something */}
      {p.tz !== myTz && [0, 182].some((d) => tzOffset(p.tz, Date.now() + d * 86400000) !== tzOffset(myTz, Date.now() + d * 86400000)) && (
        <button className={s.linkBtn} onClick={() => set({ tz: myTz })}>
          Use my current zone ({myTz.replace(/_/g, " ")})
        </button>
      )}
      <div className={s.hours}>
        {WEEKDAYS.map((d) => {
          const r = p.hours[d] || [];
          const on = r.length > 0;
          return (
            <div key={d} className={s.hourRow}>
              <label className={s.dayToggle}>
                <input type="checkbox" checked={on} onChange={(e) => setDay(d, e.target.checked ? [["10:00", "18:00"]] : [])} />
                {DAY_LABEL[d]}
              </label>
              {on ? (
                <span className={s.ranges}>
                  {r.map(([a, b], i) => (
                    <span key={i} className={s.range}>
                      <input type="time" step={900} value={a} onChange={(e) => setDay(d, r.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} />
                      <span>-</span>
                      <input
                        type="time"
                        step={900}
                        value={b === "24:00" ? "23:59" : b}
                        onChange={(e) => setDay(d, r.map((x, j) => (j === i ? [x[0], e.target.value === "23:59" ? "24:00" : e.target.value] : x)))}
                      />
                      {r.length > 1 && (
                        <button className={s.x} aria-label="Remove range" onClick={() => setDay(d, r.filter((_, j) => j !== i))}>
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  {r.length < 3 && (
                    <button className={s.linkBtn} onClick={() => setDay(d, [...r, [r[r.length - 1][1] < "19:00" ? "19:00" : "08:00", r[r.length - 1][1] < "19:00" ? "20:00" : "09:00"]])}>
                      + split
                    </button>
                  )}
                </span>
              ) : (
                <span className={s.off}>Off</span>
              )}
            </div>
          );
        })}
      </div>

      <div className={s.grid2}>
        <label>
          Gap before
          <select value={p.bufferBefore} onChange={(e) => set({ bufferBefore: Number(e.target.value) })}>
            {[0, 5, 10, 15, 30].map((m) => (
              <option key={m} value={m}>{m ? `${m} min` : "None"}</option>
            ))}
          </select>
        </label>
        <label>
          Gap after
          <select value={p.bufferAfter} onChange={(e) => set({ bufferAfter: Number(e.target.value) })}>
            {[0, 5, 10, 15, 30].map((m) => (
              <option key={m} value={m}>{m ? `${m} min` : "None"}</option>
            ))}
          </select>
        </label>
        <label>
          Minimum notice
          <select value={p.minNotice} onChange={(e) => set({ minNotice: Number(e.target.value) })}>
            {NOTICE.map(([m, l]) => (
              <option key={m} value={m}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          Book up to
          <select value={p.daysAhead} onChange={(e) => set({ daysAhead: Number(e.target.value) })}>
            {[7, 14, 21, 30, 60].map((d) => (
              <option key={d} value={d}>{d} days ahead</option>
            ))}
          </select>
        </label>
        <label>
          Max per day
          <select value={p.maxPerDay} onChange={(e) => set({ maxPerDay: Number(e.target.value) })}>
            {[0, 1, 2, 3, 4, 6, 8].map((n) => (
              <option key={n} value={n}>{n ? `${n} meetings` : "No limit"}</option>
            ))}
          </select>
        </label>
        <label>
          Link name
          <input className={s.text} value={p.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
        </label>
      </div>
      <label className={s.label}>Invite title ({"{name}"} becomes their name)</label>
      <input className={s.text} value={p.title} onChange={(e) => set({ title: e.target.value })} />

      <div className={s.actions}>
        <button className={s.primary} disabled={!dirty || saving} onClick={() => save()}>
          {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
        </button>
        {dirty && <button onClick={() => setP(JSON.parse(saved))}>Undo</button>}
      </div>

      <h3 className={s.recentHead}>Upcoming from this link</h3>
      <div className={s.recent}>
        {upcoming.length === 0 && <div className={s.empty}>No bookings yet. Meeting length: {fmtDuration(p.duration)}.</div>}
        {upcoming.map((b, i) => (
          <div key={`${b.at}${i}`} className={`${s.offer} ${b.gone ? s.gone : ""}`}>
            <div className={s.booking}>
              {b.name} ({b.email}){b.gone && <span className={s.goneNote}> · removed from your calendar, time is open again</span>}
            </div>
            <div className={s.offerTop}>
              {fmtDay(b.start, myTz)}, {fmtRange(b.start, b.end, myTz)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

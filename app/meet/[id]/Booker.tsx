"use client";

import { useEffect, useMemo, useState } from "react";
import { dayKey, fmtDay, fmtDuration, fmtRange, fmtTime, type PublicOffer } from "../../../lib/slots/offers";
import s from "./meet.module.css";

type Done = { start: string; end: string; meet: string | null };

export default function Booker({ id, ownerName }: { id: string; ownerName: string }) {
  const [offer, setOffer] = useState<PublicOffer | null>(null);
  const [error, setError] = useState("");
  const [tz, setTz] = useState("");
  const [day, setDay] = useState("");
  const [pick, setPick] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [guests, setGuests] = useState("");
  const [showGuests, setShowGuests] = useState(false);
  const [sending, setSending] = useState(false);
  const [formErr, setFormErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  // ?from=&to= comes from a one-click time in the message: show just that window first.
  const [focus, setFocus] = useState<[number, number] | null>(null);

  const [zones, setZones] = useState<string[]>([]);
  async function load() {
    const r = await fetch(`/api/meet/${id}`, { cache: "no-store" });
    if (r.status === 404) return setError("This link doesn't exist.");
    const j = await r.json();
    if (!r.ok) return setError(j.error || "Something went wrong.");
    setOffer(j);
  }
  useEffect(() => {
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const q = new URLSearchParams(location.search);
    const f = Date.parse(q.get("from") || ""), t = Date.parse(q.get("to") || "");
    if (f && t && t > f) setFocus([f, t]);
    try {
      setZones((Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone"));
    } catch {}
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const byDay = useMemo(() => {
    const m = new Map<string, string[]>();
    if (!offer || !tz) return m;
    for (const st of offer.starts) {
      const k = dayKey(st, tz);
      m.set(k, [...(m.get(k) || []), st]);
    }
    return m;
  }, [offer, tz]);
  const dayKeys = Array.from(byDay.keys());
  // a meeting that overlaps the clicked time range counts (it may start just before midnight)
  const inFocus = (st: string) => !!focus && !!offer && Date.parse(st) < focus[1] && Date.parse(st) + offer.duration * 60000 > focus[0];
  const focusStarts = offer && focus ? offer.starts.filter(inFocus) : [];
  useEffect(() => {
    if (focusStarts.length && tz) {
      setDay(dayKey(focusStarts[0], tz));
      if (focusStarts.length === 1) setPick(focusStarts[0]);
      return;
    }
    if (dayKeys.length && !byDay.has(day)) setDay(dayKeys[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byDay]);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setFormErr("");
    try {
      const r = await fetch(`/api/meet/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ start: pick, name, email, note, tz, guests }),
      });
      const j = await r.json().catch(() => ({ error: "Something went wrong." }));
      if (!r.ok) {
        setFormErr(j.error || "Something went wrong.");
        if (r.status === 409) {
          setPick("");
          load();
        }
        return;
      }
      setDone(j);
    } finally {
      setSending(false);
    }
  }

  const dur = offer ? offer.duration * 60000 : 0;
  const guestCount = new Set(guests.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => x && x !== email.trim().toLowerCase())).size;

  if (done) {
    return (
      <main className={s.page}>
        <div className={`${s.card} ${s.doneCard}`}>
          <div className={s.tick}>✓</div>
          <h1>You're booked with {ownerName}</h1>
          <p className={s.when}>
            {fmtDay(done.start, tz)}, {fmtRange(done.start, done.end, tz)}
            <br />
            <span>{tz.replace(/_/g, " ")}</span>
          </p>
          {done.meet && (
            <p>
              Google Meet: <a href={done.meet}>{done.meet.replace("https://", "")}</a>
            </p>
          )}
          <p className={s.sub}>
            A calendar invite is on its way to {email}
            {guestCount ? ` and ${guestCount} guest${guestCount > 1 ? "s" : ""}` : ""}.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className={s.page}>
      <div className={s.card}>
        <div className={s.left}>
          <div className={s.host}>{ownerName}</div>
          <h1>{offer ? `${fmtDuration(offer.duration)} call` : "Book a time"}</h1>
          {offer && <div className={s.detail}>◷ {fmtDuration(offer.duration)}</div>}
          <div className={s.detail}>▶ Google Meet</div>
          <label className={s.tzLabel}>
            Time zone
            <select value={tz} onChange={(e) => setTz(e.target.value)}>
              {(zones.includes(tz) ? zones : [tz, ...zones]).map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          {dayKeys.length > 0 && (
            <>
              <div className={s.sectionHead}>Select a day</div>
              <div className={s.days}>
                {dayKeys.map((k) => (
                  <button
                    key={k}
                    className={k === day ? s.on : ""}
                    onClick={() => {
                      setDay(k);
                      setPick("");
                      setFocus(null);
                    }}
                  >
                    {fmtDay(byDay.get(k)![0], tz)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className={s.right}>
          {error ? (
            <p className={s.msg}>{error}</p>
          ) : !offer ? (
            <p className={s.msg}>Loading times…</p>
          ) : offer.status === "cancelled" ? (
            <p className={s.msg}>{ownerName.split(" ")[0]} has taken these times back. Ask for new ones.</p>
          ) : offer.status !== "open" ? (
            <p className={s.msg}>This link has already been used. Ask {ownerName.split(" ")[0]} for new times.</p>
          ) : !dayKeys.length ? (
            <p className={s.msg}>
              {offer.kind === "personal"
                ? `No open times right now. Check back soon or email ${ownerName.split(" ")[0]}.`
                : `None of these times are free anymore. Ask ${ownerName.split(" ")[0]} for new ones.`}
            </p>
          ) : (
            <>
              {focus && !focusStarts.length && (
                <p className={s.note}>That time isn't free anymore. Here are the other open times.</p>
              )}
              <div className={s.sectionHead}>{day && byDay.get(day) ? fmtDay(byDay.get(day)![0], tz) : ""}</div>
              <div className={s.times}>
                {(byDay.get(day) || []).filter((st) => !focusStarts.length || inFocus(st)).map((st) =>
                  st === pick ? (
                    <form key={st} className={s.form} onSubmit={book}>
                      <div className={s.picked}>
                        {fmtRange(st, Date.parse(st) + dur, tz)}
                        <button type="button" className={s.x} onClick={() => setPick("")} aria-label="Pick another time">
                          ×
                        </button>
                      </div>
                      <input required placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                      <input required type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
                      {showGuests ? (
                        <>
                          <input
                            placeholder="anna@company.com, ben@company.com"
                            value={guests}
                            onChange={(e) => setGuests(e.target.value)}
                            autoFocus
                            aria-label="Guest emails, separated by commas"
                          />
                          <div className={s.guestHint}>Add several people by separating their emails with commas (up to 5).</div>
                        </>
                      ) : (
                        <button type="button" className={s.addGuests} onClick={() => setShowGuests(true)}>
                          + Add guests (separate emails with commas)
                        </button>
                      )}
                      <textarea placeholder="Anything to share before the call? (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                      {formErr && <div className={s.err}>{formErr}</div>}
                      <button className={s.confirm} disabled={sending}>
                        {sending ? "Booking…" : "Confirm"}
                      </button>
                    </form>
                  ) : (
                    <button key={st} className={s.time} onClick={() => setPick(st)}>
                      {fmtTime(st, tz).toLowerCase().replace(" ", "")}
                    </button>
                  ),
                )}
              </div>
              {focusStarts.length > 0 && (
                <button className={s.showAll} onClick={() => setFocus(null)}>
                  Show all times
                </button>
              )}
              {formErr && !pick && <div className={s.err}>{formErr}</div>}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

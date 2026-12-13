# Slots

A small, self-hosted, Vimcal-style availability picker on top of Google Calendar.

You drag free times on a week grid, copy a short text plus a booking link, and send it. The other person opens `/meet/<id>`, picks a time, and gets a Google Calendar invite with a Meet link. No accounts, no third-party scheduling service: just a Next.js app, your Google Calendar, and a Vercel Blob store.

## What it does

**For you, at `/slots` (password-protected)**

- Week grid with your real Google Calendar events. Drag to offer times, click for a single slot, arrow keys to change week, Esc to clear.
- Meeting length (15 min to 1.5 h) and an editable event title (`{name}` becomes the guest's name).
- **Copy text** puts a plain list of times on the clipboard, plus HTML where each time is a link straight to that slot. **Copy link** gives just the booking link.
- **Find times** fills your free gaps on the next 3, 5 or 10 workdays between the hours you choose.
- **Holds**: optionally put "hold" events on your calendar for the offered times, with your own title and color. They are removed once the guest books. Click a hold to book it yourself.
- **Conflict mode** per link: check your calendar, ignore it, or only count meetings that have outside guests (internal domains are your own plus `SLOTS_INTERNAL_DOMAINS`).
- **Time zones**: up to 6. Extra zones get their own hour column on the grid; click a zone chip to lead the text with it.
- **Sent**: every link you made, its status and bookings, with View (show it on the grid), Reuse times, Copy link and Open.
- **Personal link**: an always-on link at `/meet/<slug>` with working hours per weekday, gaps before and after, minimum notice, how far ahead, and a cap per day.

**For guests, at `/meet/<id>`**

- Only open times are shown. Your other events and their titles never leave the server.
- Times shown in the guest's own time zone (switchable).
- Booking creates the event on your calendar with a Google Meet link and invites the guest.
- Rate limits per IP and per email, and links are stripped from guest names and notes.

## Try it in 30 seconds (fake calendar)

```bash
npm install
```

```bash
npm run demo
```

Open http://localhost:3005/slots. Demo mode uses a made-up calendar and stores data in `tmp/`. It never runs in production.

## Set it up for real

1. **Google OAuth client.** In Google Cloud Console: create a project, enable the **Google Calendar API**, set up the OAuth consent screen (add yourself as a test user), then create an **OAuth client ID** of type *Web application*. Add the redirect URI `https://<your-domain>/slots/oauth` (and `http://localhost:3000/slots/oauth` for local use).
2. **Deploy to Vercel.** Import this repo as a new project.
3. **Blob store.** In the Vercel project: Storage, create a **Blob** store and connect it. This adds `BLOB_READ_WRITE_TOKEN`.
4. **Environment variables** (see `.env.example`):
   - `SLOTS_OWNER_NAME`: your name, shown to guests
   - `SLOTS_USER` and `SLOTS_PASSWORD`: your login for `/slots`
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
   - optional: `SLOTS_ORIGIN` (pins the OAuth redirect origin, e.g. `https://example.com`), `SLOTS_INTERNAL_DOMAINS`
5. **Redeploy**, open `/slots`, log in, and click **Connect Google Calendar** once. The refresh token is kept in the Blob store under `slots/`.

## How it's built

- Next.js 14 App Router, TypeScript, CSS modules. No UI or Google client libraries: Calendar calls are plain `fetch`.
- Storage: private Vercel Blob objects under `slots/` (offers, personal link settings, the Google token), written with ETag checks so two bookings can't take the same time.
- `middleware.ts` puts a browser password prompt on `/slots` and only accepts same-site JSON for changes there.

```
lib/slots/       google.ts (Calendar API), offers.ts (links and times), personal.ts (personal link),
                 find.ts (Find times), store.ts (Blob storage), limit.ts (rate limits), config.ts
app/slots/       the picker (Picker.tsx, PersonalPanel.tsx) and its owner-only API
app/meet/[id]/   the guest booking page
app/api/meet/    the public booking API
```

To use different storage (a database, KV, files), replace the four functions in `lib/slots/store.ts`.

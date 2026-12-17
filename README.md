# OpenVimcal

**Paste your free times straight into any email. Guests click one and it's booked.**

A self-hosted, open-source take on Vimcal's "share availability" flow, on top of your own Google Calendar. One small Next.js app. No accounts, no subscription, no scheduling company in the middle.

[**Try the live demo**](https://openvimcal-demo.vercel.app/slots) (fake calendar, nothing is sent) · [Deploy your own](#set-it-up) · [MIT license](LICENSE)

[![CI](https://github.com/pratyush-r8/OpenVimcal/actions/workflows/ci.yml/badge.svg)](https://github.com/pratyush-r8/OpenVimcal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0d7c66.svg)](LICENSE)

![Drag free times, copy, paste into an email, guest books](docs/demo.gif)

## Why

Calendly-style links make the other person do the work: open a page, scan a month, pick. Writing times out by hand is worse, and you double-book yourself while they reply. (Cal.com is great if you want a full booking-page product. This is the other approach: the times sit inside your own message.)

OpenVimcal does it the way the fastest people already do it:

1. **Drag** a few free blocks on your week (or click **Fill in my free times**).
2. **Copy** and paste into your email or chat:

   ```
   Do any of these times (EST) work for a 30 min call? If it's easier, you can pick one here to book:
   https://cal.you.com/meet/x7k2p9

   Mon, Jan 4:
     • 10am - 12pm

   Tue, Jan 5:
     • 2pm - 4pm
   ```

   In email, each time range is a link to the booking page showing just those times.
3. The guest **clicks**, and gets a Google Calendar invite with a Meet link. Your calendar is checked again when they click, so a time that filled up in the meantime can't be booked.

It runs on your own Vercel account or server, with your own Google keys. Your calendar data never touches anyone else's servers.

*An independent open-source project, not affiliated with or endorsed by Vimcal.*

## What it does

**For you, at `/slots` (password-protected)**

- Week grid with your real Google Calendar events. Drag to offer times, click for a single slot, arrow keys to change week, Esc to clear.
- Meeting length (15 min to 1.5 h) and an editable event title (`{name}` becomes the guest's name).
- **Copy text** puts a plain list of times on the clipboard, plus HTML where each time is a link straight to that slot. **Copy link** gives just the booking link.
- **Find times** fills your free gaps on the next 3, 5 or 10 workdays between the hours you choose.
- **Holds**: optionally put "hold" events on your calendar for the offered times, with your own title and color. On a single-use link they are removed once the guest books. Click a hold to book it yourself.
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

Open http://localhost:3005/slots. Demo mode uses a made-up calendar and stores data in `tmp/`. It only runs in production if you also set `SLOTS_PUBLIC_DEMO=1`, which is how the [hosted demo](https://openvimcal-demo.vercel.app/slots) works.

## Set it up

Two parts: a Google OAuth client (so the app can use your calendar), then a place to run it. About 15 minutes.

### 1. Google OAuth client

In [Google Cloud Console](https://console.cloud.google.com/):

1. Create a project and enable the **Google Calendar API** (APIs & Services, Library).
2. Set up the **OAuth consent screen** (Google Auth Platform, Branding and Audience):
   - **Google Workspace account** (you@yourcompany.com): choose **Internal**. Done.
   - **Personal Gmail**: choose **External**, then under Audience click **Publish app** so the status is **In production**. You do not need Google's verification to use it yourself.
   - Do not leave an External app in **Testing**. Google expires its sign-ins after 7 days, and your booking links quietly stop working. (Even in production, a sign-in unused for 6 months expires: just click Connect again.)
3. Under **Data access**, add the scope `.../auth/calendar.events` (plus `openid` and `email`). The app can see and create events on your calendars. It cannot read your email.
4. Under **Clients**, create an **OAuth client ID** of type **Web application** with the redirect URI `https://<your-domain>/slots/oauth`. Add `http://localhost:3000/slots/oauth` too if you want to run it locally.
5. Keep the client ID and client secret for the next step.

With a personal Gmail app that is not verified, Google shows a "Google hasn't verified this app" screen when you connect. That's expected for an app you made yourself: click **Advanced**, then **Go to (your app)**.

### 2a. Run it on Vercel (easiest)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fpratyush-r8%2FOpenVimcal&env=SLOTS_OWNER_NAME,SLOTS_PASSWORD,GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET&envDescription=Your%20name%2C%20a%20password%20for%20%2Fslots%2C%20and%20your%20Google%20OAuth%20client&envLink=https%3A%2F%2Fgithub.com%2Fpratyush-r8%2FOpenVimcal%23set-it-up&stores=%5B%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

The button copies this repo to your GitHub, asks for the settings below, and creates a private **Blob** store for your data. Doing it by hand instead: import the repo in Vercel, add a Blob store under Storage (it sets `BLOB_READ_WRITE_TOKEN`), and add the settings.

### 2b. Run it on your own server (Docker)

```bash
cp .env.example .env
```

Fill in `.env`, then:

```bash
docker build -t openvimcal . && docker run -d -p 127.0.0.1:3000:3000 -v openvimcal-data:/data --env-file .env openvimcal
```

Put it behind HTTPS (Caddy, nginx, Cloudflare Tunnel) at the domain you used in the redirect URI, and set `SLOTS_ORIGIN` to that address. The port is bound to 127.0.0.1 so visitors can only reach it through your proxy, which matters for the rate limits (see `SLOTS_TRUST_PROXY`). Without a Blob token, data is kept as JSON files in `/data` (or `SLOTS_DATA_DIR`). Run one copy only, and back up that folder: it holds your Google sign-in.

Without Docker: `npm ci && npm run build && npm start`, with the settings in `.env.local`.

### 3. Settings

| Variable | Needed | What it is |
| --- | --- | --- |
| `SLOTS_OWNER_NAME` | yes | Your name, shown to guests and in default event titles |
| `SLOTS_PASSWORD` | yes | Password for `/slots` (the browser asks for it). At least 12 characters: `/slots` stays locked until it is |
| `SLOTS_USER` | no | Username for `/slots`, default `owner` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | From step 1 |
| `BLOB_READ_WRITE_TOKEN` | on Vercel | Set for you when you connect a Blob store |
| `SLOTS_DATA_DIR` | no | Folder for the JSON files when there is no Blob store, default `./data` |
| `SLOTS_ORIGIN` | self-hosted | Your public address, e.g. `https://cal.example.com`. Needed behind a proxy, and if you use www or several domains, so the Google redirect always matches |
| `SLOTS_TRUST_PROXY` | no | Header holding the visitor's real IP, for the booking rate limits. `cf-connecting-ip` behind Cloudflare, `x-real-ip` if your nginx sets it. Default: the last `x-forwarded-for` entry (Caddy, nginx, Traefik add it). Ignored on Vercel |
| `SLOTS_INTERNAL_DOMAINS` | no | Extra company email domains for "only hide meetings with outside people" |

### 4. Connect your calendar

Open `https://<your-domain>/slots`, log in, and click **Connect Google Calendar** once. If Google says the client secret is invalid, open `/slots/api/check`: it shows the length and last 4 characters of the keys the app actually sees, which catches pasting mistakes.

## Good to know

- **One person per install.** Each copy serves one calendar owner. A team would run one copy each.
- **Rate limits** on public booking (per visitor, per email, and per guest email) are kept in memory. That's fine on one server. On Vercel each instance counts on its own, so the limits are looser there.
- **Bookings can only come from the booking page.** Other websites can't make their visitors' browsers book on your calendar.
- **Known gap:** two different links offering the same time (say, your personal link and a one-off link) can both be booked if two people click within a second or two. Holds and your calendar normally prevent this; a fix is welcome.
- **Guests' details** (name, email, note) are stored with the offer and sent to Google as the invite. Nothing goes anywhere else: no analytics, no third parties.

## How it's built

- Next.js 14 App Router, TypeScript, CSS modules. No UI or Google client libraries: Calendar calls are plain `fetch`.
- Storage: private Vercel Blob objects under `slots/`, or JSON files on disk when self-hosted (offers, personal link settings, the Google token). Writes are checked so two bookings can't take the same time.
- `middleware.ts` puts a browser password prompt on `/slots` and only accepts same-site JSON for changes there.

```
lib/slots/       google.ts (Calendar API), offers.ts (links and times), personal.ts (personal link),
                 find.ts (Find times), store.ts (Blob or file storage), limit.ts (rate limits), config.ts
app/slots/       the picker (Picker.tsx, PersonalPanel.tsx) and its owner-only API
app/meet/[id]/   the guest booking page
app/api/meet/    the public booking API
```

To use different storage (a database, KV, files), replace the four functions in `lib/slots/store.ts`.

## Tests

```bash
npm test
```

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md); issues labeled [good first issue](https://github.com/pratyush-r8/OpenVimcal/labels/good%20first%20issue) are a good place to start. Security problems: see [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).

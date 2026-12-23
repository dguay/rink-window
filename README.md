# 2027 World Juniors

Static web app for the **2027 IIHF World Junior Championship** (December 26, 2026 to January 5, 2027 in Edmonton and Red Deer, Alberta).

Drag a free-time window across the lit ice rink to see which puck drops fit your schedule in your local timezone. Empty windows magnetically snap to the next scheduled puck drop. Export single games or a custom set of teams and stages as RFC 5545 `.ics` files (with configurable reminders), subscribe to live calendar feeds, open Google Calendar or Outlook Web in one tap, copy plain-text watch-group snippets, or print a full tournament schedule.

## Features

- All **29 verified official puck drops** baked in canonical ISO-8601 UTC (derived from Hockey Canada / IIHF `America/Edmonton` year-round UTC-6 schedule)
- Automatic visitor timezone detection (`Intl.DateTimeFormat`), searchable full-IANA timezone combobox (pinned presets plus city, country, abbreviation, and UTC-offset search including half-hour zones), 12h/24h clock toggle, and explicit midnight rollover indicators
- Interactive lit ice rink window drag, rail-grip resize, folded quiet overnight hours, keyboard controls, team highlighting that moves the window to the team's game, today or on its next game day (with Undo), magnetic snap across gaps and rest days, spoiler-free live next puck-drop countdown, and vertical timeline `Now` marker
- One **Export & Feeds** dialog with two tabs. `Custom download` builds an `.ics` file from teams, stages, or a preset (`All 29 games`, `Playoffs & Medals`, `Gold & Bronze`), opens with a ready-made selection, and holds the reminder lead time (`None`, `15m`, `30m`, `60m`) saved for every download. `Live calendar feed` offers `Subscribe in Calendar` and `Copy feed link`. Both share one collapsed Apple, Google, and Outlook help disclosure
- One `Add to Calendar` menu per game: `.ics` download (with `Import steps` in its confirmation), Google Calendar, and Outlook Web
- One `Tools & export` menu for custom export and feeds, printing, and reminder lead time
- Build-time static subscribable `.ics` / `webcal://` feeds (`/feeds/all.ics` plus per-nation feeds for all 10 teams, each with a fixed 15-minute reminder) and installable offline PWA support (web app manifest, PNG icons, and clean-URL offline service worker)
- Personal picks at `/picks`: put both groups in order, pick every playoff game, then share a picture or a short link that a friend can compare with their own picks. No account, no server, never graded
- Watch-group sharing and printing: one Share menu for the active window (deep link or plain-text plan), plain-text snippets for single games (with manual-copy fallback), and a high-contrast multi-day printable tournament schedule (full 29 games or highlighted nation)
- Light ("Morning Skate") and Dark ("Carbon Arena") themes, self-hosted fonts, custom SVG favicon, and Open Graph social preview card
- Zero backend, zero environment variables, zero accounts, zero scores or spoilers, zero ads

## Development and Verification

```sh
npm install
npm run dev
```

Run the full verification suite (TypeScript check, Vitest unit suite across schedule, timezone, ICS, feeds, and share modules, production `vite build` with static `.ics` feed and service worker generation, and Playwright E2E suite against the built `dist/` bundle):

```sh
npm run check
```

## Deploy to Vercel

This repository ships with [`vercel.json`](./vercel.json) configured for static Vite deployment (`npm run build` -> `dist/`). Import the repository in Vercel with zero environment variables required.

Privacy-friendly visitor telemetry uses cookie-free [Vercel Web Analytics](https://vercel.com/docs/analytics) (`@vercel/analytics/react`, mounted in `src/main.tsx` for production builds only), which is enabled and live on production. It reports unique visitors, page views, referrers, and countries without cookies or personal data. `vercel.json` keeps `/_vercel/*` out of the SPA rewrite, and the service worker sends `/_vercel/*` to the network only, never caching it (offline, it answers with an empty `204`). The local `vite preview` server answers `/_vercel/insights/*` with a no-op stub so offline and E2E checks stay clean.

The canonical production URL is **https://worldjuniors.vercel.app** (`SITE_ORIGIN` in [`src/lib/site.ts`](./src/lib/site.ts)). Static feed URLs, Open Graph/Twitter metadata, `<link rel="canonical">`, and the build-time `/robots.txt` and `/sitemap.xml` all point at this origin. `vercel.json` serves both crawler files as `text/plain` / `application/xml` (excluded from the SPA rewrite), and the service worker never intercepts them.

At build time (and in `vite dev`), `transformIndexHtml` in `vite/staticPublishPlugin.ts` pre-renders crawlable content into `index.html` from `src/data/schedule.ts` via the pure generators in [`src/lib/prerender.ts`](./src/lib/prerender.ts): a spoiler-free schedule overview inside `#root` (dates, both venues, all 10 nations, and all 29 puck drops in arena time and UTC) plus one schema.org JSON-LD `@graph` in `<head>` (`WebApplication`, the tournament `SportsEvent`, and 29 game `SportsEvent`s). Crawlers and no-JS readers see the overview; with JavaScript, a head script hides it before first paint and React's `createRoot` replaces it on mount. Do not hand-edit schedule text into `index.html`.

The build also emits clean-URL landing pages, one per participating nation (`/canada`, `/czechia`, `/finland`, `/germany`, `/latvia`, `/norway`, `/slovakia`, `/sweden`, `/switzerland`, `/usa`), plus `/calendar` and `/picks`, as `dist/<slug>.html` from the same built `index.html` and bundle. Slugs come from the schedule data ([`src/lib/landingRoutes.ts`](./src/lib/landingRoutes.ts)); [`src/lib/landing.ts`](./src/lib/landing.ts) gives each page its own title, description, Open Graph/Twitter tags, self-referencing canonical, scoped JSON-LD, a spoiler-free matchup table and `.ics` / `webcal://` feed links. Every landing URL is listed in `sitemap.xml` and excluded from the `vercel.json` SPA rewrite. With JavaScript, `/canada` boots the app with Canada highlighted (as `/?team=CAN` does; an explicit `?team=` wins), and `/calendar` opens the Export & Feeds dialog on its live feed tab (closing it leaves the schedule at the same address; shared window links point at `/`). The service worker caches each landing page under its own path, so it never replaces the `/` shell.

### Search Indexing and Webmaster Setup

Production search verification, analytics, and automated [IndexNow](https://www.indexnow.org/) notifications are already live:

- **Vercel Web Analytics**: active on `https://worldjuniors.vercel.app` with cookie-free visitor and page-view reporting.
- **Google Search Console** and **Bing Webmaster Tools**: `https://worldjuniors.vercel.app` is verified (including the Google verification meta tag in [`index.html`](./index.html)) with `https://worldjuniors.vercel.app/sitemap.xml` submitted in both consoles.
- **Automated IndexNow**: the verification key file is shipped at [`public/194b2865cf52e8452de52e48f057c92a.txt`](./public/194b2865cf52e8452de52e48f057c92a.txt) (served at `https://worldjuniors.vercel.app/194b2865cf52e8452de52e48f057c92a.txt`). The payload generator in [`src/lib/indexnow.ts`](./src/lib/indexnow.ts) derives `host`, `key`, `keyLocation`, and the deduplicated canonical `urlList` from `SITE_ORIGIN` and `SITEMAP_SITE_PATHS`. On every push to `main` (including playoff matchup updates on January 1, January 3, and January 5) and on manual `workflow_dispatch` runs (with an optional `dry_run` input), [`.github/workflows/indexnow.yml`](./.github/workflows/indexnow.yml) builds the site, verifies `dist/sitemap.xml`, `dist/<key>.txt`, and the built HTML pages, and submits the payload to `https://api.indexnow.org/indexnow`.

Run the IndexNow CLI locally to validate or submit:

```sh
# Validate the key file and print the exact IndexNow JSON payload without sending a network request
node scripts/submit-indexnow.mjs --dry-run

# Verify built dist/ artifacts (after npm run build) in dry-run mode
node scripts/submit-indexnow.mjs --verify-dist --dry-run

# Submit the verified URLs live to IndexNow
node scripts/submit-indexnow.mjs --verify-dist
```

## Schedule Attribution

Official schedule data verified against the [IIHF 2027 World Junior Championship](https://www.iihf.com/en/events/2027/wm20) and [Hockey Canada Schedule](https://www.hockeycanada.ca/en-ca/team-canada/men/junior/2026-27/world-championship/stats/schedule).

# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Hockey fans across North America and Europe planning which 2027 IIHF World Junior Championship games fit into their holiday free time between December 26, 2026 and January 5, 2027. They often check schedules from a different timezone than the Alberta host arenas, work around family and travel plans, and want to commit matching games to a personal calendar without stumbling onto scores or clutter.

## Product Purpose

This app turns the 29-game 2027 IIHF World Junior Championship schedule into a time-window planner in the visitor's local timezone. Instead of manually converting arena start times across a static table, visitors place a free-time window on a 24-hour ice rink timeline, immediately see which full games fit that slot, and export chosen games to their calendar in one tap. Success means a fan can find a watchable game and add a reliable reminder to their calendar in seconds with zero timezone math and zero spoiler risk.

## Positioning

Time-window-first schedule discovery rather than a static fixture table or live-score hub. Visitors start from when they are actually free, drag or resize a window across an interactive 24-hour rink, get magnetically snapped to the next scheduled puck drop when a slot or rest day is empty, and export calendar files directly from a permanently static, spoiler-free, zero-account web app.

## Operating Context

- Used on desktop and mobile browsers during the holiday period (December 26, 2026 to January 5, 2027) across North American and European timezones, where late Edmonton/Red Deer puck drops frequently cross midnight into the visitor's next calendar day.
- Integrates into visitors' existing calendar tools via RFC 5545 `.ics` downloads (single game, active window, team, or custom multi-team/stage builder), build-time static subscribable `.ics` / `webcal://` feeds, and one-tap Google Calendar and Outlook Web compose URLs.
- Shared between friends, family, or watch-group members via query-parameter URLs (`tz`, `day`, `start`, `duration`, `team`, `clock`, `theme`), one-tap plain-text watch-plan clipboard snippets (with manual-copy fallback), and a high-contrast multi-day printable tournament schedule.
- Deployed as a static, installable offline PWA to Vercel (`https://worldjuniors.vercel.app/`) with no server runtime, environment variables, or external API calls.

## Capabilities and Constraints

- **Scope:** Strictly the 2027 IIHF World Junior Championship (29 official games across Rogers Place in Edmonton and Marchant Crane Centrium in Red Deer, Alberta).
- **Canonical schedule data:** All 29 verified puck drops stored in ISO-8601 UTC (`src/data/schedule.ts`), derived from official IIHF and Hockey Canada schedules using `America/Edmonton` (permanent UTC-6). Every game assumes a 150-minute duration for fit and calendar end-time calculations.
- **Timezone handling & live discovery:** Automatic visitor timezone detection via `Intl.DateTimeFormat`, a searchable full-IANA timezone combobox with pinned North American/European/global presets (searchable by city, country, IANA identifier, abbreviation, or UTC offset, including half-hour zones), 12h/24h clock format toggle, arena-time reference when viewing outside `America/Edmonton`, explicit midnight-rollover indicators (`Next day for you`, `Ends at midnight`, and `Finishes past midnight`), a spoiler-free live next puck-drop countdown with jump-to-game action, and a vertical timeline `Now` marker (hidden post-tournament).
- **Interactive window controls:** Pointer drag, bare-ice scrub, rail-grip resize (start grip on the top rail, end grip on the bottom rail, clear of pucks; minimum 150 minutes up to full day) with edge times shown while adjusting, preset duration toggles (`3h`, `4h`, `6h`, `All`), puck click-to-center, nation highlighting that moves the window to that nation's game when it falls outside, or jumps to its next game day (or its nearest earlier one) when the active day has none, magnetic snap across empty gaps and tournament rest days (January 1 and January 3 in arena time), one-step Undo (button or `z`) for every snap and jump, and one-tap jump to the next puck drop. A link that names a day always opens on that day; a team link or landing page without one opens on the team's first game day.
- **Timeline framing:** On days without an early puck drop, the empty hours after midnight fold into a hatched strip labeled `Quiet until 10 AM` (10% of the sheet, up to 4 PM), so games and their 2.5h trails spread across the rest. Hour ticks stay at their true mapped position and the window still reaches every hour. Days with an early game keep a linear 24-hour scale. One mapping (`src/lib/timelineScale.ts`) drives everything drawn on or read from the sheet.
- **Calendar export & subscriptions:** One-tap RFC 5545 `.ics` downloads (`src/lib/ics-core.ts` and `src/lib/ics.ts`: CRLF line endings, 75-octet UTF-8 line folding, deterministic UIDs, and configurable `VALARM` reminder lead time of `None`, `15 min`, `30 min`, or `60 min` persisted locally), one-tap Google Calendar and Outlook Web compose links, and build-time static subscribable `.ics` / `webcal://` feeds (`/feeds/all.ics` plus `/feeds/<code3>.ics` for all 10 participating nations, each with a fixed 15-minute reminder). A single **Export & Feeds** dialog holds the custom download (teams, stages, and the presets `All 29 games`, `Playoffs & Medals`, and `Gold & Bronze`; it opens on the highlighted nation plus the medal games, or on `Playoffs & Medals`), the live calendar feed (`Subscribe in Calendar`, `Copy feed link`), the only reminder control, and one collapsed Apple/Google/Outlook help disclosure. `/calendar` opens it on the feed tab.
- **Schedule ledger:** Matching games are ruled rows, not cards: local puck drop and matchup first, then stage and venue, then one `Add to Calendar` menu (`Apple & Outlook (.ics)`, `Google Calendar (Web)`, `Outlook (Web)`) and a quiet `Copy`. The results header holds at most one batch button (`Add all N games`, or the highlighted team's whole schedule, named in the label, while the list shows that team) and one `Tools & export` menu (Export & Feeds, print, reminder lead time); the text plan lives only in `Share`. The confirmation after an `.ics` download from the page links to `Import steps`.
- **Watch-group sharing, printing & offline PWA:** Shareable URL state (`tz`, `day`, `start`, `duration`, `team`, `clock`, `theme`), a single `Share` menu for the active window (`Copy link`, `Copy text plan`), one-tap plain-text snippets for single games (all with an accessible manual-copy fallback panel), a high-contrast `@media print` multi-day tournament schedule (all 29 games or highlighted nation), and installable offline PWA support (`public/manifest.webmanifest`, brand-derived PNG icons, and a service worker precaching the clean-URL app shell).
- **Personal picks (`/picks`):** One header button, the only filled control in the masthead (`Make picks`, shortened to `Picks` on phones), opens a separate page where a visitor predicts the whole tournament in 17 taps: each group's finishing order, then the relegation game, quarterfinals, re-seeded semifinals, bronze, and gold, one full-screen choice at a time, with one-tap undo and a reset that undo can take back. The top-left corner keeps the 2027 World Juniors brand and rink mark as the link back to the schedule; undo and reset sit in a bar at the bottom. It ends in a 1080x1350 picture to share, copy, or save and a short link (`/picks?p=<code>&by=<name>`) that carries the picks themselves. A friend who opens the link can make their own picks and compare line by line. Picks and the optional name stay in the visitor's browser and in links they choose to send. Predictions are the visitor's own opinion: the page never grades them, never shows an outcome, and gives no odds. Analytics never receives the picks or the name of a shared link, on any address. Semifinal re-seeding uses group place, then tournament seeding, because points and goal difference cannot be known from a predicted order.
- **Permanent architectural and editorial constraints:** Zero backend, zero accounts, zero ads, no cookies or personal data (only cookie-free, aggregate Vercel Web Analytics for unique visitors, page views, referrers, and countries), and permanently spoiler-free (never display live or final scores). Playoff games (relegation, quarterfinals, semifinals, bronze, and gold medal games) use TBD bracket labels by default, with only optional manual static updates allowed once playoff matchups are determined.
- **Terminology:** Use "puck drop" for start times, "window" for the visitor's free-time interval, "rest day" for days with no scheduled games, and official IIHF stage and venue names (`Rogers Place`, `Marchant Crane Centrium`).

## Brand Commitments

- **Product name:** 2027 World Juniors.
- **Canonical URL:** `https://worldjuniors.vercel.app/` (single source of truth: `SITE_ORIGIN` in `src/lib/site.ts`). The root app declares `<link rel="canonical" href="https://worldjuniors.vercel.app/" />`, so query-parameter share links consolidate onto the root URL; each clean-URL landing page (`/canada` ... `/usa`, `/calendar`) declares its own self-referencing canonical, and the build emits `/robots.txt` and `/sitemap.xml` on that origin.
- **Search console setup (manual, after each new domain or deploy target):** Verify `https://worldjuniors.vercel.app` and submit `https://worldjuniors.vercel.app/sitemap.xml` in Google Search Console and Bing Webmaster Tools; optionally ping IndexNow. These dashboard steps are not automated by the repository.
- **Voice:** Say each fact once per screen: no helper line that repeats a heading, a pressed button or a menu. Direct, utilitarian sports schedule copy; clear time and stage facts without filler, hype, or spoiler-prone commentary. Speak to hockey fans, not developers: no protocol names such as RFC 5545 or webcal in anything a visitor reads.
- **Existing brand assets:** Custom SVG favicon (`public/favicon.svg`), Open Graph social preview image (`public/og-card.png`), and installable PWA manifest and PNG icon set (`public/manifest.webmanifest`, `public/icons/*`).
- **Attribution:** Always credit the official IIHF 2027 World Junior Championship and Hockey Canada schedules with direct links (`TOURNAMENT_META` in `src/data/schedule.ts`).

## Evidence on Hand

- `src/data/schedule.ts`: Verified 29-game official 2027 IIHF World Junior Championship schedule with ISO-8601 UTC timestamps, venues, groups, rounds, and TBD playoff metadata.
- `src/data/schedule.test.ts`, `src/lib/ics.test.ts`, `src/lib/feeds.test.ts`, `src/lib/share.test.ts`, `src/lib/timelineScale.test.ts`, and `src/lib/time.test.ts`: Automated Vitest verification covering all 29 games, RFC 5545 `.ics` generation and reminder options, static feeds, plain-text watch-group snippets, the folded timeline scale, and full-IANA timezone/countdown/NOW-marker/nation-jump helpers.
- `vite/staticPublishPlugin.ts` and `vercel.json`: Build-time static `.ics` feed, `robots.txt`, `sitemap.xml`, and service worker generation with hosting headers and clean-URL rewrites (crawler files bypass the SPA rewrite and the service worker).
- `src/lib/site.ts` and `src/lib/seo.ts`: Canonical origin, search and social copy, and pure `robots.txt` / `sitemap.xml` generators (`src/lib/seo.test.ts` verifies them alongside `index.html` metadata and `vercel.json`).
- `src/lib/prerender.ts`: Pure build-time generators for the crawlable, spoiler-free schedule overview injected into `#root` and the schema.org JSON-LD (`WebApplication`, tournament and 29 game `SportsEvent`s) injected into `<head>`; verified by `src/lib/prerender.test.ts` and by Playwright against the raw served HTML.
- `src/lib/landingRoutes.ts` and `src/lib/landing.ts`: Data-derived clean-URL landing routes (one per nation plus `/calendar`) and their pure page generators (head metadata, scoped JSON-LD, crawlable matchup tables and feed links); verified by `src/lib/landing.test.ts` and Playwright.
- `src/picks/`: The picks page, loaded only on `/picks`: bracket rules, link code, saved picks, and picture drawing as separate modules under `lib/`; verified by `src/picks/picks.test.ts` and `e2e/picks.spec.ts`.
- `e2e/rink-window.spec.ts`: Playwright end-to-end verification suite covering searchable IANA timezone conversion, live countdown and `Now` marker, dragging, magnetic snap, configurable reminders, the Export & Feeds dialog, the schedule ledger with its menus and touch targets, Outlook links, static feeds, offline PWA reload, watch-group snippets, print schedules, and responsive layouts.
- `public/favicon.svg`, `public/og-card.png`, `public/manifest.webmanifest`, and `public/icons/*`: Shipped icon, Open Graph preview, and PWA install assets.
- **Absences not to fabricate:** No TV or streaming broadcast channel listings, no ticket-purchase links or pricing, no live scores or standings feeds, no user testimonials, and no usage or traffic metrics.

## Product Principles

1. **Free time first, fixtures second:** Every workflow starts from when the fan can watch, letting the schedule filter and snap to their availability instead of forcing manual table scanning.
2. **Zero timezone ambiguity:** Local times, timezone abbreviations, arena-time references, and midnight date crossings must always be explicit and verifiable.
3. **Permanently static and spoiler-free:** Never introduce accounts, servers, ads, or game scores; trust comes from instant load times and guaranteed zero spoilers.
4. **One-tap commitment:** Moving a discovered game into a real calendar or sharing a window with a friend must work immediately with standards-compliant `.ics` files and clean URLs.
5. **Verified facts only:** Ship only confirmed IIHF and Hockey Canada schedule data; never invent broadcast channels, ticket details, or playoff matchups before they are official. Matchups on `/picks` are the visitor's own prediction and are always labeled as picks.

## Accessibility & Inclusion

- Target **WCAG AA** accessibility across light and dark modes.
- Full keyboard control for the interactive rink window (`ArrowLeft`/`ArrowRight` in 15-minute steps, `Shift` for 60-minute steps, `[` and `]` to resize) and puck markers (`Enter`/`Space`), with semantic `role="slider"`, ARIA value attributes, and `aria-live="polite"` status announcements.
- Every control is at least 44x44px on phones, and a single-game day fits a 390px page of at most 1000px.
- Honor user reduced-motion preferences (`MotionConfig reducedMotion="user"`).

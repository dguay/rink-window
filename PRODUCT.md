# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Hockey fans across North America and Europe planning which 2027 IIHF World Junior Championship games fit into their holiday free time between December 26, 2026 and January 5, 2027. They often check schedules from a different timezone than the Alberta host arenas, work around family and travel plans, and want to commit matching games to a personal calendar without stumbling onto scores or clutter.

## Product Purpose

This app turns the 29-game 2027 IIHF World Junior Championship schedule into a time-window planner in the visitor's local timezone. Instead of manually converting arena start times across a static table, visitors place a free-time window on a 24-hour ice rink timeline, immediately see which full games fit that slot, and export chosen games to their calendar in one tap. Success means a fan can find a watchable game and add a reliable reminder to their calendar in seconds with zero timezone math and zero spoiler risk.

## Positioning

Time-window-first schedule discovery rather than a static fixture table or live-score hub. Visitors start from when they are actually free, drag or resize a window across an interactive 24-hour rink, get magnetically snapped to the next scheduled puck drop when a slot or rest day is empty, and export RFC 5545 calendar invites directly from a permanently static, spoiler-free, zero-account web app.

## Operating Context

- Used on desktop and mobile browsers during the holiday period (December 26, 2026 to January 5, 2027) across North American and European timezones, where late Edmonton/Red Deer puck drops frequently cross midnight into the visitor's next calendar day.
- Integrates into visitors' existing calendar tools via RFC 5545 `.ics` downloads (Apple Calendar, Outlook, desktop/mobile calendar apps) and Google Calendar template URLs.
- Shared between friends, family, or watch-group members via query-parameter URLs that preserve timezone, day, window start, window duration, and theme preference.
- Deployed as a static single-page web app to Vercel (`https://rink-window.vercel.app/`) with no server runtime, environment variables, or external API calls.

## Capabilities and Constraints

- **Scope:** Strictly the 2027 IIHF World Junior Championship (29 official games across Rogers Place in Edmonton and Marchant Crane Centrium in Red Deer, Alberta).
- **Canonical schedule data:** All 29 verified puck drops stored in ISO-8601 UTC (`src/data/schedule.ts`), derived from official IIHF and Hockey Canada schedules using `America/Edmonton` (permanent UTC-6). Every game assumes a 150-minute duration for fit and calendar end-time calculations.
- **Timezone handling:** Automatic visitor timezone detection via `Intl.DateTimeFormat`, a curated North American/European/global timezone selector, arena-time reference when viewing outside `America/Edmonton`, and explicit midnight-rollover indicators (`Next day for you` and `Finishes past midnight`).
- **Interactive window controls:** Pointer drag, bare-ice scrub, side-tab resize (minimum 150 minutes up to full day), preset duration toggles (`2.5h`, `3h`, `4h`, `6h`, `All`), puck click-to-center, magnetic snap across empty gaps and tournament rest days (January 1 and January 3 in arena time), and one-tap jump to the next puck drop.
- **Calendar export contract:** One-tap RFC 5545 `.ics` file download (CRLF line endings, 75-octet UTF-8 line folding, deterministic UIDs, 15-minute `VALARM` reminder) and Google Calendar render links.
- **Shareable URL contract:** Preserves and reads `tz`, `day`, `start`, `duration`, and `theme` query parameters, with one-tap link copy.
- **Permanent architectural and editorial constraints:** Zero backend, zero accounts, zero ads, zero tracking, and permanently spoiler-free (never display live or final scores). Playoff games (relegation, quarterfinals, semifinals, bronze, and gold medal games) use TBD bracket labels by default, with only optional manual static updates allowed once playoff matchups are determined.
- **Terminology:** Use "puck drop" for start times, "window" for the visitor's free-time interval, "rest day" for days with no scheduled games, and official IIHF stage and venue names (`Rogers Place`, `Marchant Crane Centrium`).

## Brand Commitments

- **Product name:** 2027 World Juniors.
- **Canonical URL:** `https://rink-window.vercel.app/`.
- **Voice:** Direct, utilitarian sports schedule copy; clear time and stage facts without filler, hype, or spoiler-prone commentary.
- **Existing brand assets:** Custom SVG favicon (`public/favicon.svg`) and Open Graph social preview image (`public/og-card.png`).
- **Attribution:** Always credit the official IIHF 2027 World Junior Championship and Hockey Canada schedules with direct links (`TOURNAMENT_META` in `src/data/schedule.ts`).

## Evidence on Hand

- `src/data/schedule.ts`: Verified 29-game official 2027 IIHF World Junior Championship schedule with ISO-8601 UTC timestamps, venues, groups, rounds, and TBD playoff metadata.
- `src/data/schedule.test.ts` and `src/lib/ics.test.ts`: Automated Vitest verification covering all 29 games and RFC 5545 `.ics` generation/parsing.
- `e2e/rink-window.spec.ts`: Playwright end-to-end verification suite covering timezone conversion, dragging, magnetic snap, calendar export, and responsive layouts.
- `public/favicon.svg` and `public/og-card.png`: Shipped icon and Open Graph preview assets.
- **Absences not to fabricate:** No TV or streaming broadcast channel listings, no ticket-purchase links or pricing, no live scores or standings feeds, no user testimonials, and no usage or traffic metrics.

## Product Principles

1. **Free time first, fixtures second:** Every workflow starts from when the fan can watch, letting the schedule filter and snap to their availability instead of forcing manual table scanning.
2. **Zero timezone ambiguity:** Local times, timezone abbreviations, arena-time references, and midnight date crossings must always be explicit and verifiable.
3. **Permanently static and spoiler-free:** Never introduce accounts, servers, ads, or game scores; trust comes from instant load times and guaranteed zero spoilers.
4. **One-tap commitment:** Moving a discovered game into a real calendar or sharing a window with a friend must work immediately with standards-compliant `.ics` files and clean URLs.
5. **Verified facts only:** Ship only confirmed IIHF and Hockey Canada schedule data; never invent broadcast channels, ticket details, or playoff matchups before they are official.

## Accessibility & Inclusion

- Target **WCAG AA** accessibility across light and dark modes.
- Full keyboard control for the interactive rink window (`ArrowLeft`/`ArrowRight` in 15-minute steps, `Shift` for 60-minute steps, `[` and `]` to resize) and puck markers (`Enter`/`Space`), with semantic `role="slider"`, ARIA value attributes, and `aria-live="polite"` status announcements.
- Honor user reduced-motion preferences (`MotionConfig reducedMotion="user"`).

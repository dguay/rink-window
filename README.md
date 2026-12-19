# 2027 World Juniors

Static web app for the **2027 IIHF World Junior Championship** (December 26, 2026 to January 5, 2027 in Edmonton and Red Deer, Alberta).

Drag a free-time window across the lit ice rink to see which puck drops fit your schedule in your local timezone. Empty windows magnetically snap to the next scheduled puck drop. One tap downloads an RFC 5545 `.ics` calendar file (with a 15-minute reminder) or opens Google Calendar.

## Features

- All **29 verified official puck drops** baked in canonical ISO-8601 UTC (derived from Hockey Canada / IIHF `America/Edmonton` year-round UTC-6 schedule)
- Automatic visitor timezone conversion (`Intl.DateTimeFormat`) with explicit midnight rollover indicators and timezone switcher
- Interactive lit ice rink window drag, side-tab resize, keyboard controls, and magnetic snap across gaps and rest days
- One-tap `.ics` export and Google Calendar launch links
- Light ("Morning Skate") and Dark ("Night Arena") themes, self-hosted fonts, custom SVG favicon, and Open Graph social preview card
- Zero backend, zero environment variables, zero accounts, zero scores or spoilers, zero ads

## Development and Verification

```sh
npm install
npm run dev
```

Run the full verification suite (TypeScript check, 29-game & 29-ICS Vitest suite, production `vite build`, and Playwright E2E suite against the built `dist/` bundle):

```sh
npm run check
```

## Deploy to Vercel

This repository ships with [`vercel.json`](./vercel.json) configured for static Vite deployment (`npm run build` -> `dist/`). Import the repository in Vercel with zero environment variables required.

## Schedule Attribution

Official schedule data verified against the [IIHF 2027 World Junior Championship](https://www.iihf.com/en/events/2027/wm20) and [Hockey Canada Schedule](https://www.hockeycanada.ca/en-ca/team-canada/men/junior/2026-27/world-championship/stats/schedule).

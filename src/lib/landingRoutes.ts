import type { TeamSlot } from '../data/schedule';
import { getParticipatingNations } from './feeds';

/**
 * Clean-URL landing routes (`/canada`, `/usa`, `/calendar`, `/picks`, ...) shared by the app, the build
 * plugin (static HTML, sitemap, preview routing) and the generated service worker.
 *
 * The nation list is derived from the schedule (`getParticipatingNations()`), never hand-kept:
 * adding or renaming a seeded nation in `src/data/schedule.ts` adds or renames its page.
 * Pure functions only (no DOM, no Node APIs).
 */

export const CALENDAR_LANDING_SLUG = 'calendar';
export const CALENDAR_LANDING_PATH = `/${CALENDAR_LANDING_SLUG}`;

export const PICKS_LANDING_SLUG = 'picks';
export const PICKS_LANDING_PATH = `/${PICKS_LANDING_SLUG}`;
/** Query of a shared picks link: the picks code and the optional name. */
export const PICKS_PARAM = 'p';
export const NAME_PARAM = 'by';

/**
 * Searchers type the short form for a few nations. Keyed by IIHF code; every other nation's
 * slug is its English name, lowercased and hyphenated (e.g. `Czechia` to `czechia`).
 */
const NATION_SLUG_OVERRIDES: Readonly<Record<string, string>> = {
  USA: 'usa',
};

export interface NationLandingRoute {
  kind: 'nation';
  slug: string;
  /** Clean URL path without trailing slash, e.g. `/canada`. */
  path: string;
  /** Output file in `dist/`, e.g. `canada.html` (served at `/canada` by `cleanUrls`). */
  fileName: string;
  team: TeamSlot;
}

export interface CalendarLandingRoute {
  kind: 'calendar';
  slug: string;
  path: string;
  fileName: string;
}

/** Personal tournament picks: its own lazy-loaded page, not a view of the schedule app. */
export interface PicksLandingRoute {
  kind: 'picks';
  slug: string;
  path: string;
  fileName: string;
}

export type LandingRoute = NationLandingRoute | CalendarLandingRoute | PicksLandingRoute;

/** `United States` to `united-states`; strips diacritics and anything outside `[a-z0-9]`. */
export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getNationLandingSlug(team: Pick<TeamSlot, 'code' | 'name'>): string {
  const slug = NATION_SLUG_OVERRIDES[team.code] ?? slugify(team.name);
  if (!slug) throw new Error(`Cannot derive a landing slug for ${team.code}`);
  return slug;
}

function toRoutePaths(slug: string): { path: string; fileName: string } {
  return { path: `/${slug}`, fileName: `${slug}.html` };
}

/** One landing route per participating (seeded) nation, sorted by nation name. */
export function listNationLandingRoutes(
  nations: readonly TeamSlot[] = getParticipatingNations()
): NationLandingRoute[] {
  const routes = nations
    .filter((team) => !team.isTbd)
    .map((team) => {
      const slug = getNationLandingSlug(team);
      return { kind: 'nation' as const, slug, ...toRoutePaths(slug), team };
    });
  const seen = new Set<string>([CALENDAR_LANDING_SLUG, PICKS_LANDING_SLUG]);
  for (const route of routes) {
    if (seen.has(route.slug)) throw new Error(`Duplicate landing slug: ${route.slug}`);
    seen.add(route.slug);
  }
  return routes;
}

export function getCalendarLandingRoute(): CalendarLandingRoute {
  return { kind: 'calendar', slug: CALENDAR_LANDING_SLUG, ...toRoutePaths(CALENDAR_LANDING_SLUG) };
}

export function getPicksLandingRoute(): PicksLandingRoute {
  return { kind: 'picks', slug: PICKS_LANDING_SLUG, ...toRoutePaths(PICKS_LANDING_SLUG) };
}

/** Every landing route: each nation, then `/calendar` and `/picks`. */
export function listLandingRoutes(
  nations: readonly TeamSlot[] = getParticipatingNations()
): LandingRoute[] {
  return [...listNationLandingRoutes(nations), getCalendarLandingRoute(), getPicksLandingRoute()];
}

/** Clean landing paths (`/canada`, ..., `/calendar`, `/picks`), e.g. for the sitemap and service worker. */
export const LANDING_PAGE_PATHS: readonly string[] = listLandingRoutes().map((route) => route.path);

/**
 * Maps a request pathname to its landing route. Tolerates a trailing slash, a `.html` suffix and
 * letter case (`/Canada/`, `/canada.html`); anything else, including `/`, returns null.
 */
export function resolveLandingRoute(
  pathname: string,
  routes: readonly LandingRoute[] = listLandingRoutes()
): LandingRoute | null {
  const normalized = pathname
    .split(/[?#]/)[0]
    .toLowerCase()
    .replace(/\/+$/, '')
    .replace(/\.html$/, '');
  if (!normalized) return null;
  return routes.find((route) => route.path === normalized) ?? null;
}

/**
 * Keeps app-written URLs reload-safe on a nation landing path. While the highlighted nation is
 * the path's nation the clean path stays (`/canada?tz=...&team=CAN`); once the visitor clears or
 * changes the highlight the path moves to `/`, so a reload never re-applies the old nation.
 * Mutates and returns `url`.
 */
export function reconcileLandingPath(url: URL, selectedNation: string): URL {
  const route = resolveLandingRoute(url.pathname);
  if (route?.kind === 'nation' && route.team.code !== selectedNation) {
    url.pathname = '/';
  }
  return url;
}

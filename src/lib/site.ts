/**
 * Canonical site identity shared by the app, build plugin, static feeds, and SEO output.
 *
 * `SITE_ORIGIN` is the single source of truth for the permanent production address.
 * It has no trailing slash; use `buildCanonicalUrl` to join paths onto it.
 */
export const SITE_ORIGIN = 'https://worldjuniors.vercel.app';

/** Canonical root URL (with trailing slash), used for `<link rel="canonical">` and `og:url`. */
export const SITE_ROOT_URL = `${SITE_ORIGIN}/`;

/** Canonical Open Graph / Twitter card image path on `SITE_ORIGIN`. */
export const SITE_OG_IMAGE_PATH = '/og-card.png';

/** Absolute Open Graph / Twitter card image URL. */
export const SITE_OG_IMAGE_URL = `${SITE_ORIGIN}${SITE_OG_IMAGE_PATH}`;

/**
 * Search and social copy. `index.html` hard-codes these values (so crawlers see them
 * without running JavaScript); unit tests assert the HTML stays in sync with them.
 * Copy rule: no em dashes or middle dots, spoiler-free, title <= 65 and description <= 165 chars.
 */
export const SITE_TITLE = '2027 World Juniors Schedule in Your Timezone: Edmonton, Red Deer';
export const SITE_DESCRIPTION =
  'All 29 games of the 2027 World Juniors in Edmonton and Red Deer, auto-converted to your local timezone, with one-tap .ics downloads and live calendar feeds.';
export const SITE_SOCIAL_TITLE = '2027 World Juniors Schedule in Your Timezone';
export const SITE_SOCIAL_DESCRIPTION =
  'Every 2027 World Juniors puck drop in Edmonton and Red Deer, converted to your local timezone automatically. Add games to your calendar or follow a live feed.';

/**
 * Builds an absolute canonical URL for a site path on `origin` (default `SITE_ORIGIN`).
 * Query strings and fragments are stripped so share links consolidate onto one URL.
 */
export function buildCanonicalUrl(sitePath: string = '/', origin: string = SITE_ORIGIN): string {
  const withoutQuery = sitePath.split(/[?#]/)[0] ?? '';
  const cleanPath = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  return `${origin.replace(/\/+$/, '')}${cleanPath}`;
}

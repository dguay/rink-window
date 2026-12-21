import { LANDING_PAGE_PATHS } from './landingRoutes';
import { buildCanonicalUrl, SITE_ORIGIN } from './site';

/**
 * Crawler-facing static files generated at build time by `vite/staticPublishPlugin.ts`.
 * Pure functions only, so later work (pre-rendered pages, landing pages) can extend the
 * path list without touching the generators.
 */

export const ROBOTS_TXT_PATH = '/robots.txt';
export const SITEMAP_XML_PATH = '/sitemap.xml';
export const ROBOTS_TXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
export const SITEMAP_XML_CONTENT_TYPE = 'application/xml; charset=utf-8';
export const SEO_FILE_CACHE_CONTROL = 'public, max-age=3600, must-revalidate';

/**
 * Site paths listed in `sitemap.xml`: the root app plus every generated clean-URL landing page
 * (`/canada`, ..., `/calendar`), from the same route list that emits the pages.
 */
export const SITEMAP_SITE_PATHS: readonly string[] = ['/', ...LANDING_PAGE_PATHS];

export interface SitemapEntry {
  /** Site path such as `/` or `/teams/can` (query strings are stripped). */
  path: string;
  /** Optional W3C date (`YYYY-MM-DD` or full ISO-8601 timestamp with timezone). */
  lastmod?: string;
}

export interface SeoStaticFile {
  /** Relative output file name in `dist/`, e.g. `robots.txt`. */
  fileName: string;
  /** Public URL path, e.g. `/robots.txt`. */
  path: string;
  contentType: string;
  content: string;
}

const W3C_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

export function isValidW3cDate(value: string): boolean {
  if (!W3C_DATE_PATTERN.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildRobotsTxt(origin: string = SITE_ORIGIN): string {
  return [
    'User-agent: *',
    'Allow: /',
    '',
    `Sitemap: ${buildCanonicalUrl(SITEMAP_XML_PATH, origin)}`,
    '',
  ].join('\n');
}

export function buildSitemapXml(
  entries: readonly (string | SitemapEntry)[] = SITEMAP_SITE_PATHS,
  origin: string = SITE_ORIGIN
): string {
  const seen = new Set<string>();
  const urlBlocks: string[] = [];

  for (const entry of entries) {
    const normalized: SitemapEntry = typeof entry === 'string' ? { path: entry } : entry;
    const loc = buildCanonicalUrl(normalized.path, origin);
    if (seen.has(loc)) continue;
    seen.add(loc);

    const lines = ['  <url>', `    <loc>${escapeXml(loc)}</loc>`];
    if (normalized.lastmod !== undefined) {
      if (!isValidW3cDate(normalized.lastmod)) {
        throw new Error(`Invalid sitemap lastmod for ${normalized.path}: ${normalized.lastmod}`);
      }
      lines.push(`    <lastmod>${escapeXml(normalized.lastmod)}</lastmod>`);
    }
    lines.push('  </url>');
    urlBlocks.push(lines.join('\n'));
  }

  if (urlBlocks.length === 0) {
    throw new Error('sitemap.xml requires at least one site path');
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urlBlocks,
    '</urlset>',
    '',
  ].join('\n');
}

/** All crawler-facing files to emit at build time and serve in dev/preview. */
export function buildSeoStaticFiles(options?: {
  sitePaths?: readonly (string | SitemapEntry)[];
  origin?: string;
}): SeoStaticFile[] {
  const origin = options?.origin ?? SITE_ORIGIN;
  return [
    {
      fileName: 'robots.txt',
      path: ROBOTS_TXT_PATH,
      contentType: ROBOTS_TXT_CONTENT_TYPE,
      content: buildRobotsTxt(origin),
    },
    {
      fileName: 'sitemap.xml',
      path: SITEMAP_XML_PATH,
      contentType: SITEMAP_XML_CONTENT_TYPE,
      content: buildSitemapXml(options?.sitePaths ?? SITEMAP_SITE_PATHS, origin),
    },
  ];
}

/** Paths the service worker must never intercept and the SPA rewrite must never capture. */
export const CRAWLER_FILE_PATHS: readonly string[] = [ROBOTS_TXT_PATH, SITEMAP_XML_PATH];

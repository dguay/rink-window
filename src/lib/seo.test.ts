import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildServiceWorkerSource } from '../../vite/staticPublishPlugin';
import { buildAllStaticFeeds, buildFeedHttpsUrl, CANONICAL_SITE_ORIGIN } from './feeds';
import {
  buildRobotsTxt,
  buildSeoStaticFiles,
  buildSitemapXml,
  CRAWLER_FILE_PATHS,
  isValidW3cDate,
  ROBOTS_TXT_CONTENT_TYPE,
  SITEMAP_SITE_PATHS,
  SITEMAP_XML_CONTENT_TYPE,
} from './seo';
import {
  buildCanonicalUrl,
  SITE_DESCRIPTION,
  SITE_OG_IMAGE_URL,
  SITE_ORIGIN,
  SITE_ROOT_URL,
  SITE_SOCIAL_DESCRIPTION,
  SITE_SOCIAL_TITLE,
  SITE_TITLE,
} from './site';

const REPO_ROOT = path.resolve(__dirname, '../..');
const INDEX_HTML = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

function decodeHtmlAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Returns the `content` of every <meta> whose `attr` (name/property) equals `key`. */
function metaContents(html: string, attr: 'name' | 'property', key: string): string[] {
  const tags = html.match(/<meta\b[^>]*>/gis) ?? [];
  const results: string[] = [];
  for (const tag of tags) {
    const keyMatch = tag.match(new RegExp(`\\b${attr}="([^"]*)"`, 'i'));
    if (!keyMatch || keyMatch[1] !== key) continue;
    const contentMatch = tag.match(/\bcontent="([^"]*)"/i);
    if (contentMatch) results.push(decodeHtmlAttr(contentMatch[1]));
  }
  return results;
}

function canonicalHrefs(html: string): string[] {
  const tags = html.match(/<link\b[^>]*>/gis) ?? [];
  return tags
    .filter((tag) => /\brel="canonical"/i.test(tag))
    .map((tag) => decodeHtmlAttr(tag.match(/\bhref="([^"]*)"/i)?.[1] ?? ''));
}

/**
 * Minimal XML well-formedness check: single prolog, balanced and properly nested
 * elements, a single root, and no stray text outside it.
 */
function assertWellFormedXml(xml: string): string {
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  const body = xml.replace(/^<\?xml[^?]*\?>/, '');
  expect(body).not.toContain('<?');
  const stack: string[] = [];
  let root: string | null = null;
  const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/y;
  let pos = 0;
  while (pos < body.length) {
    tokenRe.lastIndex = pos;
    const match = tokenRe.exec(body);
    expect(match, `unparseable XML near offset ${pos}`).not.toBeNull();
    pos = tokenRe.lastIndex;
    const [, closing, name, , selfClosing, text] = match!;
    if (text !== undefined) {
      if (stack.length === 0) expect(text.trim()).toBe('');
      expect(text).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
      continue;
    }
    if (closing) {
      expect(stack.pop()).toBe(name);
    } else {
      if (stack.length === 0) {
        expect(root).toBeNull();
        root = name;
      }
      if (!selfClosing) stack.push(name);
    }
  }
  expect(stack).toEqual([]);
  expect(root).not.toBeNull();
  return root!;
}

describe('canonical site origin', () => {
  it('centralizes the production origin on https://worldjuniors.vercel.app without a trailing slash', () => {
    expect(SITE_ORIGIN).toBe('https://worldjuniors.vercel.app');
    expect(SITE_ORIGIN.endsWith('/')).toBe(false);
    expect(CANONICAL_SITE_ORIGIN).toBe(SITE_ORIGIN);
    expect(SITE_ROOT_URL).toBe('https://worldjuniors.vercel.app/');
    expect(SITE_OG_IMAGE_URL).toBe('https://worldjuniors.vercel.app/og-card.png');
  });

  it('builds canonical URLs that strip query strings and fragments', () => {
    expect(buildCanonicalUrl()).toBe(SITE_ROOT_URL);
    expect(buildCanonicalUrl('/?tz=Europe/Stockholm&day=2026-12-27')).toBe(SITE_ROOT_URL);
    expect(buildCanonicalUrl('/#rink')).toBe(SITE_ROOT_URL);
    expect(buildCanonicalUrl('teams/can')).toBe(`${SITE_ORIGIN}/teams/can`);
    expect(buildCanonicalUrl('/', 'https://example.test/')).toBe('https://example.test/');
  });

  it('derives static feed URLs and fallbacks from the canonical origin', () => {
    expect(buildFeedHttpsUrl('/feeds/all.ics')).toBe(`${SITE_ORIGIN}/feeds/all.ics`);
    expect(buildFeedHttpsUrl('/feeds/all.ics', 'http://127.0.0.1:4173')).toBe(
      `${SITE_ORIGIN}/feeds/all.ics`
    );
    for (const feed of buildAllStaticFeeds()) {
      expect(feed.content).toContain(`URL:${SITE_ORIGIN}${feed.path}`);
      // Legacy pre-rename host must never leak into feeds.
      expect(feed.content).not.toMatch(/rink-window\.vercel\.app/);
    }
  });
});

describe('index.html canonical, search, and social metadata', () => {
  it('declares exactly one canonical link pointing at the bare canonical root', () => {
    expect(canonicalHrefs(INDEX_HTML)).toEqual([SITE_ROOT_URL]);
    expect(INDEX_HTML).toContain(`<link rel="canonical" href="${SITE_ROOT_URL}" />`);
  });

  it('keeps title, description, Open Graph, and Twitter metadata in sync with the shared copy and origin', () => {
    const titles = INDEX_HTML.match(/<title>([^<]*)<\/title>/g) ?? [];
    expect(titles).toEqual([`<title>${SITE_TITLE}</title>`]);
    expect(metaContents(INDEX_HTML, 'name', 'description')).toEqual([SITE_DESCRIPTION]);

    expect(metaContents(INDEX_HTML, 'property', 'og:url')).toEqual([SITE_ROOT_URL]);
    expect(metaContents(INDEX_HTML, 'property', 'og:image')).toEqual([SITE_OG_IMAGE_URL]);
    expect(metaContents(INDEX_HTML, 'property', 'og:title')).toEqual([SITE_SOCIAL_TITLE]);
    expect(metaContents(INDEX_HTML, 'property', 'og:description')).toEqual([
      SITE_SOCIAL_DESCRIPTION,
    ]);
    expect(metaContents(INDEX_HTML, 'name', 'twitter:title')).toEqual([SITE_SOCIAL_TITLE]);
    expect(metaContents(INDEX_HTML, 'name', 'twitter:description')).toEqual([
      SITE_SOCIAL_DESCRIPTION,
    ]);
    expect(metaContents(INDEX_HTML, 'name', 'twitter:image')).toEqual([SITE_OG_IMAGE_URL]);

    // Every absolute URL in the document head uses the canonical origin.
    const absoluteUrls = INDEX_HTML.match(/https?:\/\/[^"'\s)]+/g) ?? [];
    expect(absoluteUrls.length).toBeGreaterThan(0);
    for (const url of absoluteUrls) {
      expect(url.startsWith(`${SITE_ORIGIN}/`)).toBe(true);
    }
  });

  it('targets high-intent schedule queries within search snippet length limits and copy rules', () => {
    expect(SITE_TITLE.length).toBeLessThanOrEqual(65);
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(165);
    expect(SITE_SOCIAL_TITLE.length).toBeLessThanOrEqual(65);
    expect(SITE_SOCIAL_DESCRIPTION.length).toBeLessThanOrEqual(165);

    for (const copy of [
      `${SITE_TITLE} ${SITE_DESCRIPTION}`,
      `${SITE_SOCIAL_TITLE} ${SITE_SOCIAL_DESCRIPTION}`,
    ]) {
      expect(copy).toMatch(/2027 World Juniors/);
      expect(copy).toMatch(/Schedule/);
      expect(copy).toMatch(/Edmonton/);
      expect(copy).toMatch(/Red Deer/);
      expect(copy).toMatch(/local timezone/i);
      expect(copy).toMatch(/auto-converted|automatically/i);
      expect(copy).toMatch(/calendar/);
      expect(copy).toMatch(/live (calendar )?feed/);
      expect(copy).not.toMatch(/webcal|RFC 5545/i);
      expect(copy).not.toContain('\u2014');
      expect(copy).not.toContain('\u00b7');
      expect(copy).not.toMatch(/\b(score|scores|wins|won|beat|final result)\b/i);
    }
  });
});

describe('robots.txt and sitemap.xml generators', () => {
  it('emits robots.txt that allows crawling and references the canonical sitemap', () => {
    expect(buildRobotsTxt()).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://worldjuniors.vercel.app/sitemap.xml\n'
    );
    expect(buildRobotsTxt()).not.toMatch(/Disallow/i);
  });

  it('emits a well-formed sitemap.xml listing the canonical root URL first', () => {
    expect(SITEMAP_SITE_PATHS[0]).toBe('/');
    expect(buildSitemapXml()).toContain('<loc>https://worldjuniors.vercel.app/</loc>');
    const xml = buildSitemapXml(['/']);
    expect(xml).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        '  <url>',
        '    <loc>https://worldjuniors.vercel.app/</loc>',
        '  </url>',
        '</urlset>',
        '',
      ].join('\n')
    );
    expect(assertWellFormedXml(xml)).toBe('urlset');
    expect(xml.match(/<loc>/g)).toHaveLength(1);
  });

  it('accepts a reusable list of site paths with optional W3C lastmod, deduplicating and escaping entries', () => {
    const xml = buildSitemapXml([
      '/',
      '/?tz=Europe/Stockholm',
      { path: '/teams/can', lastmod: '2026-12-21' },
      { path: '/search?q=a&b', lastmod: '2026-12-21T10:00:00Z' },
    ]);
    expect(assertWellFormedXml(xml)).toBe('urlset');
    expect(xml.match(/<url>/g)).toHaveLength(3);
    expect(xml).toContain('<loc>https://worldjuniors.vercel.app/teams/can</loc>');
    expect(xml).toContain('<lastmod>2026-12-21</lastmod>');
    expect(xml).toContain('<loc>https://worldjuniors.vercel.app/search</loc>');
    expect(xml).toContain('<lastmod>2026-12-21T10:00:00Z</lastmod>');

    expect(buildSitemapXml(['/a&b'])).toContain('<loc>https://worldjuniors.vercel.app/a&amp;b</loc>');
    expect(() => buildSitemapXml([{ path: '/', lastmod: '21/12/2026' }])).toThrow(/lastmod/);
    expect(() => buildSitemapXml([])).toThrow();
    expect(isValidW3cDate('2026-12-21')).toBe(true);
    expect(isValidW3cDate('2026-12-21T10:00+01:00')).toBe(true);
    expect(isValidW3cDate('2026-13-45')).toBe(false);
  });

  it('bundles both crawler files with text/plain and application/xml content types', () => {
    const files = buildSeoStaticFiles();
    expect(files.map((f) => [f.fileName, f.path, f.contentType])).toEqual([
      ['robots.txt', '/robots.txt', 'text/plain; charset=utf-8'],
      ['sitemap.xml', '/sitemap.xml', 'application/xml; charset=utf-8'],
    ]);
    expect(ROBOTS_TXT_CONTENT_TYPE).toBe('text/plain; charset=utf-8');
    expect(SITEMAP_XML_CONTENT_TYPE).toBe('application/xml; charset=utf-8');
    expect(files[0].content).toBe(buildRobotsTxt());
    expect(files[1].content).toBe(buildSitemapXml());
    expect(CRAWLER_FILE_PATHS).toEqual(['/robots.txt', '/sitemap.xml']);
  });
});

describe('hosting and service worker treatment of crawler files', () => {
  const config = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf8')) as {
    rewrites: { source: string; destination: string }[];
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };

  it('excludes robots.txt and sitemap.xml from the vercel.json SPA catch-all rewrite', () => {
    expect(config.rewrites).toHaveLength(1);
    const spaRegex = new RegExp(`^${config.rewrites[0].source}$`);
    expect(config.rewrites[0].destination).toBe('/index.html');

    expect(spaRegex.test('/robots.txt')).toBe(false);
    expect(spaRegex.test('/sitemap.xml')).toBe(false);

    // Ordinary app paths still rewrite to the SPA shell
    expect(spaRegex.test('/')).toBe(true);
    expect(spaRegex.test('/some/deep/link')).toBe(true);
    expect(spaRegex.test('/schedule')).toBe(true);
    expect(spaRegex.test('/robots.txt.bak')).toBe(true);
  });

  it('sets text/plain and application/xml content types for crawler files in vercel.json', () => {
    const headersFor = (source: string) => {
      const rule = config.headers.find((h) => h.source === source);
      expect(rule).toBeDefined();
      return new Map(rule!.headers.map((h) => [h.key.toLowerCase(), h.value]));
    };
    expect(headersFor('/robots.txt').get('content-type')).toBe('text/plain; charset=utf-8');
    expect(headersFor('/sitemap.xml').get('content-type')).toBe(
      'application/xml; charset=utf-8'
    );
  });

  it('never precaches or intercepts robots.txt and sitemap.xml in the generated service worker', () => {
    const sw = buildServiceWorkerSource(
      ['/', '/assets/index-test.js', '/robots.txt', '/sitemap.xml'],
      'cafef00d01'
    );
    const precacheBlock = sw.match(/const PRECACHE_URLS = (\[[\s\S]*?\]);/);
    expect(precacheBlock).not.toBeNull();
    const precacheUrls = JSON.parse(precacheBlock![1]) as string[];
    expect(precacheUrls).toEqual(['/', '/assets/index-test.js']);

    expect(sw).toContain('const NETWORK_ONLY_PATHS = ["/robots.txt","/sitemap.xml"];');
    // The bypass returns before any respondWith call in the fetch handler.
    const fetchHandler = sw.slice(sw.indexOf("self.addEventListener('fetch'"));
    const bypassIdx = fetchHandler.indexOf(
      'if (NETWORK_ONLY_PATHS.includes(url.pathname)) return;'
    );
    expect(bypassIdx).toBeGreaterThan(-1);
    expect(bypassIdx).toBeLessThan(fetchHandler.indexOf('respondWith'));
  });
});

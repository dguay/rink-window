import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildServiceWorkerSource, getRootPrerenderOptions } from '../../vite/staticPublishPlugin';
import { GAMES, TEAMS, type TournamentGame } from '../data/schedule';
import { getParticipatingNations, getStaticFeedDefinitions } from './feeds';
import {
  buildCalendarLandingPage,
  buildLandingHtmlFiles,
  buildLandingPageHtml,
  buildLandingPages,
  buildNationLandingPage,
} from './landing';
import {
  CALENDAR_LANDING_PATH,
  getNationLandingSlug,
  LANDING_PAGE_PATHS,
  listLandingRoutes,
  listNationLandingRoutes,
  reconcileLandingPath,
  resolveLandingRoute,
  slugify,
  type NationLandingRoute,
} from './landingRoutes';
import {
  buildGameEvent,
  buildStructuredData,
  buildTournamentEvent,
  injectPrerenderedHtml,
  PRERENDER_BOOTSTRAP_SCRIPT,
  PRERENDER_OVERVIEW_ID,
  PRERENDER_STYLE,
} from './prerender';
import { PICKS_COPY } from '../picks/copy';
import { buildSeoStaticFiles, buildSitemapXml, SITEMAP_SITE_PATHS } from './seo';
import { SITE_OG_IMAGE_URL, SITE_ORIGIN, SITE_ROOT_URL } from './site';

const REPO_ROOT = path.resolve(__dirname, '../..');
const INDEX_HTML = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

type Node = Record<string, unknown>;

const EXPECTED_NATION_SLUGS = [
  'canada',
  'czechia',
  'finland',
  'germany',
  'latvia',
  'norway',
  'slovakia',
  'sweden',
  'switzerland',
  'usa',
];

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function htmlText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function headOf(html: string): string {
  return html.slice(0, html.indexOf('</head>'));
}

function metaContents(html: string, attr: 'name' | 'property', key: string): string[] {
  const tags = html.match(/<meta\b[^>]*>/gis) ?? [];
  return tags
    .filter((tag) => tag.match(new RegExp(`\\b${attr}="([^"]*)"`, 'i'))?.[1] === key)
    .map((tag) => decodeEntities(tag.match(/\bcontent="([^"]*)"/i)?.[1] ?? ''));
}

function canonicalHrefs(html: string): string[] {
  return (html.match(/<link\b[^>]*>/gis) ?? [])
    .filter((tag) => /\brel="canonical"/i.test(tag))
    .map((tag) => decodeEntities(tag.match(/\bhref="([^"]*)"/i)?.[1] ?? ''));
}

function titleOf(html: string): string {
  const matches = [...html.matchAll(/<title>([\s\S]*?)<\/title>/g)];
  expect(matches).toHaveLength(1);
  return decodeEntities(matches[0][1]);
}

function jsonLdGraph(html: string): Node[] {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  expect(blocks).toHaveLength(1);
  const parsed = JSON.parse(blocks[0][1]) as Node;
  expect(parsed['@context']).toBe('https://schema.org');
  return parsed['@graph'] as Node[];
}

function gameEvents(graph: Node[]): Node[] {
  return graph.filter((n) => n['@type'] === 'SportsEvent' && String(n['@id']).includes('#game-'));
}

function hrefs(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => decodeEntities(m[1]));
}

function feedFor(code: string) {
  const feed = getStaticFeedDefinitions().find((f) => f.nationCode === code);
  expect(feed, code).toBeDefined();
  return feed!;
}

const FILES = buildLandingHtmlFiles(INDEX_HTML);
const FILE_BY_PATH = new Map(FILES.map((f) => [f.path, f]));
const NATION_ROUTES = listNationLandingRoutes();

describe('landing route slugs', () => {
  it('derives one clean slug per participating nation from the schedule data', () => {
    expect(NATION_ROUTES).toHaveLength(getParticipatingNations().length);
    expect(NATION_ROUTES).toHaveLength(10);
    expect(NATION_ROUTES.map((r) => r.slug)).toEqual(EXPECTED_NATION_SLUGS);
    expect(NATION_ROUTES.map((r) => r.team.code).sort()).toEqual(
      Object.values(TEAMS)
        .map((t) => t.code)
        .sort()
    );
    for (const route of NATION_ROUTES) {
      expect(route.path).toBe(`/${route.slug}`);
      expect(route.fileName).toBe(`${route.slug}.html`);
      expect(route.slug).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('lists the 10 nations plus /calendar and /picks, and slugifies names deterministically', () => {
    expect(LANDING_PAGE_PATHS).toEqual([...EXPECTED_NATION_SLUGS.map((s) => `/${s}`), '/calendar', '/picks']);
    expect(listLandingRoutes().map((r) => r.kind)).toEqual([...Array(10).fill('nation'), 'calendar', 'picks']);
    expect(CALENDAR_LANDING_PATH).toBe('/calendar');
    expect(slugify('United States')).toBe('united-states');
    expect(slugify('Côte d’Ivoire')).toBe('cote-d-ivoire');
    expect(getNationLandingSlug({ code: 'USA', name: 'United States' })).toBe('usa');
    expect(getNationLandingSlug({ code: 'SUI', name: 'Switzerland' })).toBe('switzerland');
    // A newly seeded nation gets a page without touching the route module.
    expect(
      listNationLandingRoutes([
        ...getParticipatingNations(),
        { code: 'KAZ', name: 'Kazakhstan', isTbd: false },
        { code: '5A', name: '5th Group A', isTbd: true },
      ]).map((r) => r.slug)
    ).toContain('kazakhstan');
    expect(() =>
      listNationLandingRoutes([
        { code: 'AAA', name: 'Same', isTbd: false },
        { code: 'BBB', name: 'Same', isTbd: false },
      ])
    ).toThrow(/Duplicate/);
  });

  it('resolves request paths to routes, tolerating case, a trailing slash and .html', () => {
    expect(resolveLandingRoute('/canada')?.slug).toBe('canada');
    expect(resolveLandingRoute('/Canada/')?.slug).toBe('canada');
    expect(resolveLandingRoute('/usa.html')?.slug).toBe('usa');
    expect(resolveLandingRoute('/calendar')?.kind).toBe('calendar');
    expect(resolveLandingRoute('/')).toBeNull();
    expect(resolveLandingRoute('/narnia')).toBeNull();
    expect(resolveLandingRoute('/canada/extra')).toBeNull();
    expect((resolveLandingRoute('/sweden') as NationLandingRoute).team.code).toBe('SWE');
  });

  it('keeps the clean path while its nation is highlighted and moves to / once it is not', () => {
    const keep = reconcileLandingPath(new URL('https://x.test/canada?tz=UTC&team=CAN'), 'CAN');
    expect(`${keep.pathname}${keep.search}`).toBe('/canada?tz=UTC&team=CAN');
    const cleared = reconcileLandingPath(new URL('https://x.test/canada?tz=UTC'), '');
    expect(`${cleared.pathname}${cleared.search}`).toBe('/?tz=UTC');
    const switched = reconcileLandingPath(new URL('https://x.test/canada?team=SWE'), 'SWE');
    expect(switched.pathname).toBe('/');
    const calendar = reconcileLandingPath(new URL('https://x.test/calendar?team=SWE'), 'SWE');
    expect(calendar.pathname).toBe('/calendar');
    const root = reconcileLandingPath(new URL('https://x.test/?team=SWE'), 'SWE');
    expect(root.pathname).toBe('/');
  });
});

describe('landing page head metadata', () => {
  it('emits one HTML file per route, built on the same template and bundle as /', () => {
    expect(FILES.map((f) => f.fileName)).toEqual(listLandingRoutes().map((r) => r.fileName));
    for (const file of FILES) {
      expect(file.html.startsWith('<!doctype html>')).toBe(true);
      expect(file.html).toContain('<script type="module" src="/src/main.tsx"></script>');
      expect(file.html).toContain(PRERENDER_BOOTSTRAP_SCRIPT);
      expect(file.html).toContain(PRERENDER_STYLE);
      expect(file.html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    }
  });

  it('gives every page a unique title and description naming its nation (or calendar) and 2027 World Juniors', () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>([
      ...metaContents(INDEX_HTML, 'name', 'description'),
    ]);
    titles.add(titleOf(INDEX_HTML));
    for (const route of listLandingRoutes()) {
      const head = headOf(FILE_BY_PATH.get(route.path)!.html);
      const title = titleOf(head);
      const [description] = metaContents(head, 'name', 'description');
      expect(metaContents(head, 'name', 'description')).toHaveLength(1);
      const subject = { nation: route.kind === 'nation' ? route.team.name : '', calendar: 'Calendar', picks: PICKS_COPY.name }[route.kind];
      expect(title).toContain(subject);
      expect(title).toContain('2027 World Juniors');
      expect(description).toContain('2027 World Juniors');
      if (route.kind === 'nation') expect(description).toContain(route.team.name);
      if (route.kind === 'calendar') expect(description).toMatch(/calendar feeds/);
      expect(title.length, title).toBeLessThanOrEqual(65);
      expect(description.length, description).toBeLessThanOrEqual(165);
      expect(titles.has(title), title).toBe(false);
      expect(descriptions.has(description), description).toBe(false);
      titles.add(title);
      descriptions.add(description);
    }
  });

  it('has exactly one self-referencing canonical (no trailing slash) and matching Open Graph and Twitter tags', () => {
    for (const route of listLandingRoutes()) {
      const head = headOf(FILE_BY_PATH.get(route.path)!.html);
      const url = `https://worldjuniors.vercel.app/${route.slug}`;
      expect(canonicalHrefs(head)).toEqual([url]);
      expect(metaContents(head, 'property', 'og:url')).toEqual([url]);
      expect(metaContents(head, 'property', 'og:image')).toEqual([SITE_OG_IMAGE_URL]);
      expect(metaContents(head, 'name', 'twitter:image')).toEqual([SITE_OG_IMAGE_URL]);
      expect(metaContents(head, 'name', 'twitter:card')).toEqual(['summary_large_image']);
      const [ogTitle] = metaContents(head, 'property', 'og:title');
      const [ogDescription] = metaContents(head, 'property', 'og:description');
      expect(metaContents(head, 'name', 'twitter:title')).toEqual([ogTitle]);
      expect(metaContents(head, 'name', 'twitter:description')).toEqual([ogDescription]);
      const subject = { nation: route.kind === 'nation' ? route.team.name : '', calendar: 'Calendar', picks: PICKS_COPY.name }[route.kind];
      expect(ogTitle).toContain(subject);
      expect(ogDescription).toContain('2027 World Juniors');
    }
    // The root page keeps its own canonical.
    expect(canonicalHrefs(INDEX_HTML)).toEqual([SITE_ROOT_URL]);
  });

  it('follows the copy rules (no em dashes, middle dots or protocol jargon) in every page', () => {
    for (const file of FILES) {
      const visible = `${headOf(file.html)} ${htmlText(file.html.slice(file.html.indexOf('<body>')))}`;
      expect(visible, file.path).not.toMatch(/webcal|RFC 5545|HTTPS URL|UTC times|stable event/i);
      expect(file.html, file.path).not.toContain('\u2014');
      expect(file.html, file.path).not.toContain('\u00b7');
    }
  });

  it('fails loudly when the template lacks or duplicates a head anchor', () => {
    const page = buildNationLandingPage(NATION_ROUTES[0]);
    expect(() =>
      buildLandingPageHtml(INDEX_HTML.replace(/<link rel="canonical"[^>]*>/, ''), page)
    ).toThrow(/canonical/);
    expect(() =>
      buildLandingPageHtml(INDEX_HTML.replace('</title>', '</title><title>x</title>'), page)
    ).toThrow(/<title>/);
    expect(() => buildLandingPageHtml(injectPrerenderedHtml(INDEX_HTML), page)).toThrow();
  });
});

describe('landing page JSON-LD', () => {
  const rootGraph = buildStructuredData()['@graph'] as Node[];
  const rootTournament = buildTournamentEvent();

  it('scopes each nation page to exactly its feed games with the same @ids, times and venues as /', () => {
    for (const route of NATION_ROUTES) {
      const graph = jsonLdGraph(headOf(FILE_BY_PATH.get(route.path)!.html));
      const feed = feedFor(route.team.code);
      const events = gameEvents(graph);
      expect(events, route.slug).toHaveLength(feed.games.length);
      expect(events.length).toBeGreaterThan(0);
      for (const game of feed.games) {
        const event = events.find((e) => e['@id'] === `${SITE_ROOT_URL}#game-${game.id}`);
        expect(event, `${route.slug} ${game.id}`).toEqual(buildGameEvent(game));
        const rootEvent = rootGraph.find((n) => n['@id'] === event!['@id']);
        expect(rootEvent).toEqual(event);
      }
      for (const event of events) {
        const teams = [event.awayTeam, event.homeTeam] as Node[];
        expect(teams.map((t) => t.name)).toContain(route.team.name);
      }
      // No TBD playoff game is claimed for a nation.
      const tbdGames = GAMES.filter((g: TournamentGame) => g.away.isTbd || g.home.isTbd);
      for (const game of tbdGames) {
        expect(events.some((e) => e['@id'] === `${SITE_ROOT_URL}#game-${game.id}`)).toBe(false);
      }

      const tournament = graph.find((n) => n['@id'] === `${SITE_ROOT_URL}#tournament`);
      expect(tournament).toEqual(rootTournament);
      const team = graph.find((n) => n['@type'] === 'SportsTeam');
      expect(team).toMatchObject({
        '@id': `${SITE_ROOT_URL}#team-${route.team.code.toLowerCase()}`,
        name: route.team.name,
        url: `${SITE_ORIGIN}/${route.slug}`,
      });
      const webPage = graph.find((n) => n['@type'] === 'WebPage');
      expect(webPage?.url).toBe(`${SITE_ORIGIN}/${route.slug}`);
      expect(graph.filter((n) => n['@type'] === 'WebApplication')).toHaveLength(0);
    }
  });

  it('gives /calendar the tournament event and all 29 games', () => {
    const graph = jsonLdGraph(headOf(FILE_BY_PATH.get('/calendar')!.html));
    expect(graph.find((n) => n['@id'] === `${SITE_ROOT_URL}#tournament`)).toEqual(rootTournament);
    expect(gameEvents(graph)).toHaveLength(29);
    expect(graph.find((n) => n['@type'] === 'WebPage')?.url).toBe(`${SITE_ORIGIN}/calendar`);
  });

  it('keeps JSON-LD out of <body> and escapes it like the root page', () => {
    for (const file of FILES) {
      const body = file.html.slice(file.html.indexOf('<body>'));
      expect(body).not.toContain('application/ld+json');
      const block = file.html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1];
      expect(block).not.toMatch(/[<>]/);
    }
  });
});

describe('crawlable landing content', () => {
  it('puts a spoiler-free nation matchup table, venue/date summary and both feed links inside #root', () => {
    for (const route of NATION_ROUTES) {
      const html = FILE_BY_PATH.get(route.path)!.html;
      const body = html.slice(html.indexOf('<body>'));
      expect(body).toContain(`<div id="root"><section id="${PRERENDER_OVERVIEW_ID}"`);
      expect(html.match(new RegExp(`id="${PRERENDER_OVERVIEW_ID}"`, 'g'))).toHaveLength(1);
      const text = htmlText(body);
      const feed = feedFor(route.team.code);
      const rows = body.match(/<tr id="game-g\d{2}">[\s\S]*?<\/tr>/g) ?? [];
      expect(rows).toHaveLength(feed.games.length);
      for (const game of feed.games) {
        const row = rows.find((r) => r.startsWith(`<tr id="game-${game.id}">`));
        expect(row, game.id).toBeDefined();
        const opponent = game.away.code === route.team.code ? game.home : game.away;
        expect(htmlText(row!)).toContain(opponent.name);
        expect(row).toContain(game.stageLabel);
        expect(row).toContain(game.arenaTimeLabel);
        expect(row).toContain(game.venue.arena);
        expect(row).toContain(`<time datetime="${game.utcStart}">`);
      }
      expect(text).toContain(`${route.team.name} schedule at the 2027 World Juniors`);
      expect(text).toContain('Dates and venues');
      expect(text).toMatch(/First game: /);
      expect(text).toMatch(/: \d+ games?/);
      const code = route.team.code.toLowerCase();
      const links = hrefs(body);
      expect(links).toContain(`https://worldjuniors.vercel.app/feeds/${code}.ics`);
      expect(links).toContain(`webcal://worldjuniors.vercel.app/feeds/${code}.ics`);
      expect(links).toContain('/');
      expect(links).toContain('/calendar');
      expect(links).not.toContain(route.path);
      for (const other of NATION_ROUTES.filter((r) => r !== route)) {
        expect(links).toContain(other.path);
      }
      for (const link of links) {
        expect(link).not.toMatch(/\.html$|\?team=/);
      }
      expect(text).not.toMatch(/\b(score|scores|wins|won|beat|defeated|result|results)\b/i);
    }
  });

  it('lists every feed on /calendar with webcal and .ics links', () => {
    const html = FILE_BY_PATH.get('/calendar')!.html;
    const body = html.slice(html.indexOf('<body>'));
    const links = hrefs(body);
    const feeds = getStaticFeedDefinitions();
    expect(feeds).toHaveLength(11);
    for (const feed of feeds) {
      expect(links).toContain(`https://worldjuniors.vercel.app${feed.path}`);
      expect(links).toContain(`webcal://worldjuniors.vercel.app${feed.path}`);
    }
    for (const route of NATION_ROUTES) expect(links).toContain(route.path);
    expect(body.match(/<tr id="feed-[a-z]+">/g)).toHaveLength(11);
    const text = htmlText(body);
    expect(text).toContain('2027 World Juniors calendar feeds');
    expect(text).toContain('Dec 26, 2026 to Jan 5, 2027');
    expect(text).toContain('Rogers Place');
    expect(text).toContain('Marchant Crane Centrium');
    expect(text).not.toMatch(/\b(score|scores|wins|won|beat|defeated|result|results)\b/i);
  });

  it('links the root overview to every landing page with clean URLs', () => {
    const root = injectPrerenderedHtml(INDEX_HTML, getRootPrerenderOptions());
    const links = hrefs(root.slice(root.indexOf('<body>')));
    for (const p of LANDING_PAGE_PATHS) expect(links).toContain(p);
  });

  it('builds the same page objects the files are made from', () => {
    const pages = buildLandingPages();
    expect(pages.map((p) => p.route.path)).toEqual(LANDING_PAGE_PATHS);
    expect(buildCalendarLandingPage().games).toHaveLength(29);
  });
});

describe('sitemap, hosting and service worker coverage', () => {
  it('lists / and all 12 landing URLs in sitemap.xml from the same route list', () => {
    expect(SITEMAP_SITE_PATHS).toEqual(['/', ...LANDING_PAGE_PATHS]);
    const xml = buildSitemapXml();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      'https://worldjuniors.vercel.app/',
      ...listLandingRoutes().map((r) => `https://worldjuniors.vercel.app/${r.slug}`),
    ]);
    expect(buildSeoStaticFiles().find((f) => f.path === '/sitemap.xml')?.content).toBe(xml);
  });

  it('never rewrites landing pages to /index.html in vercel.json while unknown paths still fall back', () => {
    const config = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf8')) as {
      cleanUrls: boolean;
      rewrites: { source: string; destination: string }[];
    };
    expect(config.cleanUrls).toBe(true);
    const spa = new RegExp(`^${config.rewrites[0].source}$`);
    for (const p of LANDING_PAGE_PATHS) expect(spa.test(p), p).toBe(false);
    expect(spa.test('/narnia')).toBe(true);
    expect(spa.test('/canadas')).toBe(true);
    expect(spa.test('/teams/canada')).toBe(true);
    expect(spa.test('/')).toBe(true);
  });

  it('caches landing navigations per path in the service worker and never precaches <slug>.html', () => {
    const sw = buildServiceWorkerSource(
      ['/', '/assets/index-test.js', '/canada.html', '/calendar.html'],
      'feedface01'
    );
    const precache = JSON.parse(sw.match(/const PRECACHE_URLS = (\[[\s\S]*?\]);/)![1]) as string[];
    expect(precache).toEqual(['/', '/assets/index-test.js']);
    expect(sw).toContain(`const LANDING_PAGE_PATHS = ${JSON.stringify(LANDING_PAGE_PATHS)};`);

    const fnSource = sw.match(/function navigationCacheKey\(pathname\) \{[\s\S]*?\n\}/)![0];
    const navigationCacheKey = new Function(
      'APP_SHELL_URL',
      'LANDING_PAGE_PATHS',
      `${fnSource}\nreturn navigationCacheKey;`
    )('/', LANDING_PAGE_PATHS) as (p: string) => string;
    expect(navigationCacheKey('/')).toBe('/');
    expect(navigationCacheKey('/canada')).toBe('/canada');
    expect(navigationCacheKey('/canada/')).toBe('/canada');
    expect(navigationCacheKey('/calendar')).toBe('/calendar');
    expect(navigationCacheKey('/picks')).toBe('/picks');
    expect(navigationCacheKey('/narnia')).toBe('/');

    const navBlock = sw.slice(sw.indexOf("if (request.mode === 'navigate')"));
    expect(navBlock).toContain('cache.put(cacheKey, copy)');
    expect(navBlock).not.toContain('cache.put(APP_SHELL_URL, copy)');
  });
});

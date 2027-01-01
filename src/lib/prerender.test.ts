import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAMES, TEAMS, TOURNAMENT_META, VENUES, type TournamentGame } from '../data/schedule';
import {
  buildGameEventId,
  buildJsonLdScriptTag,
  buildScheduleOverviewHtml,
  buildStructuredData,
  describeMatchup,
  escapeHtml,
  formatArenaTimeLabel,
  formatCalendarDate,
  formatUtcLabel,
  getGameEndUtc,
  injectPrerenderedHtml,
  listParticipatingNations,
  PRERENDER_JS_CLASS,
  PRERENDER_OVERVIEW_ID,
  serializeJsonLd,
} from './prerender';
import { SITE_OG_IMAGE_PATH, SITE_OG_IMAGE_URL, SITE_ORIGIN, SITE_ROOT_URL } from './site';

const REPO_ROOT = path.resolve(__dirname, '../..');
const INDEX_HTML = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

type Node = Record<string, unknown>;

function extractJsonLdBlocks(html: string): string[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => m[1]
  );
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Visible text of an HTML fragment (tags stripped, entities decoded, whitespace collapsed). */
function htmlText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function graphOf(data: Node): Node[] {
  expect(data['@context']).toBe('https://schema.org');
  return data['@graph'] as Node[];
}

function gameEvents(graph: Node[]): Node[] {
  return graph.filter(
    (n) => n['@type'] === 'SportsEvent' && String(n['@id']).includes('#game-')
  );
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

const NATION_NAMES = Object.values(TEAMS).map((t) => t.name);

describe('date and time formatting', () => {
  it('formats arena reference and UTC labels deterministically', () => {
    expect(formatCalendarDate('2026-12-26')).toBe('Sat, Dec 26, 2026');
    expect(formatCalendarDate('2027-01-05')).toBe('Tue, Jan 5, 2027');
    expect(() => formatCalendarDate('Dec 26')).toThrow();
    expect(formatUtcLabel('2027-01-06T01:30:00Z')).toBe('Wed, Jan 6, 2027, 01:30 UTC');
    expect(formatArenaTimeLabel(GAMES[0])).toBe('Sat, Dec 26, 2026, 12:00 PM MDT');
    expect(getGameEndUtc({ utcStart: '2026-12-26T23:00:00Z', durationMinutes: 150 })).toBe(
      '2026-12-27T01:30:00Z'
    );
  });
});

describe('JSON-LD structured data', () => {
  const data = buildStructuredData();
  const graph = graphOf(data);

  it('contains one WebApplication on the canonical origin', () => {
    const apps = graph.filter((n) => n['@type'] === 'WebApplication');
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({
      '@id': `${SITE_ORIGIN}/#webapp`,
      url: SITE_ROOT_URL,
      applicationCategory: 'SportsApplication',
      operatingSystem: 'Any',
    });
    expect(apps[0].name).toEqual(expect.any(String));
  });

  it('contains one tournament SportsEvent covering both venues, all nations, and all games', () => {
    const tournaments = graph.filter((n) => n['@id'] === `${SITE_ORIGIN}/#tournament`);
    expect(tournaments).toHaveLength(1);
    const t = tournaments[0];
    expect(t).toMatchObject({
      '@type': 'SportsEvent',
      name: TOURNAMENT_META.name,
      url: SITE_ROOT_URL,
      startDate: '2026-12-26T18:00:00Z',
      endDate: '2027-01-06T04:00:00Z',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      image: [SITE_OG_IMAGE_URL],
      organizer: {
        '@type': 'Organization',
        name: TOURNAMENT_META.organizerName,
        url: TOURNAMENT_META.organizerUrl,
      },
    });
    const places = t.location as Node[];
    expect(places.map((p) => p.name)).toEqual(['Rogers Place', 'Marchant Crane Centrium']);
    for (const place of places) {
      expect(place['@type']).toBe('Place');
      expect(place.address).toMatchObject({ '@type': 'PostalAddress', addressRegion: 'AB', addressCountry: 'CA' });
    }
    expect(places.map((p) => (p.address as Node).addressLocality)).toEqual(['Edmonton', 'Red Deer']);
    expect((t.competitor as Node[]).map((c) => c.name).sort()).toEqual([...NATION_NAMES].sort());
    expect(t.performer).toEqual(t.competitor);
    expect((t.subEvent as Node[]).map((s) => s['@id'])).toEqual(GAMES.map((g) => buildGameEventId(g)));
    expect(t.offers).toBeUndefined();
  });

  it('contains exactly 29 game SportsEvents whose start and end times match GAMES', () => {
    const events = gameEvents(graph);
    expect(events).toHaveLength(29);
    expect(GAMES).toHaveLength(29);
    const ids = new Set(events.map((e) => e['@id']));
    expect(ids.size).toBe(29);

    for (const game of GAMES) {
      const event = events.find((e) => e['@id'] === `${SITE_ORIGIN}/#game-${game.id}`);
      expect(event, game.id).toBeDefined();
      expect(event!.startDate).toBe(game.utcStart);
      expect(Date.parse(event!.endDate as string) - Date.parse(game.utcStart)).toBe(
        game.durationMinutes * 60_000
      );
      expect(event!.endDate).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      expect(event!.superEvent).toEqual({ '@id': `${SITE_ORIGIN}/#tournament` });
      expect(event!.name).toContain(`Game ${game.gameNumber}`);
      expect(event!.image).toEqual([SITE_OG_IMAGE_URL]);
      expect(event!.organizer).toEqual({
        '@type': 'Organization',
        name: TOURNAMENT_META.organizerName,
        url: TOURNAMENT_META.organizerUrl,
      });
      expect(event!.location).toMatchObject({
        '@type': 'Place',
        name: game.venue.arena,
        address: { addressLocality: game.venue.city, addressCountry: 'CA' },
      });
      for (const [key, slot] of [
        ['awayTeam', game.away],
        ['homeTeam', game.home],
      ] as const) {
        const team = event![key] as Node;
        expect(team['@type']).toBe('SportsTeam');
        if (slot.isTbd) {
          expect(team.name).toBe(`TBD (${slot.name})`);
        } else {
          expect(team.name).toBe(slot.name);
          expect(NATION_NAMES).toContain(team.name);
        }
      }
      expect(event!.performer).toEqual([event!.awayTeam, event!.homeTeam]);
      expect(event!.offers).toBeUndefined();
    }
  });

  it('uses only canonical, schema.org, or official IIHF URLs, real shipped images, and invents no ticket offers', () => {
    expect(fs.existsSync(path.join(REPO_ROOT, 'public', SITE_OG_IMAGE_PATH.replace(/^\/+/, '')))).toBe(
      true
    );
    const urls = collectStrings(data).filter((s) => /^https?:\/\//.test(s));
    for (const url of urls) {
      const allowed =
        url.startsWith(`${SITE_ORIGIN}/`) ||
        url.startsWith('https://schema.org/') ||
        url === 'https://schema.org' ||
        url === TOURNAMENT_META.sourceUrl ||
        url === TOURNAMENT_META.organizerUrl;
      expect(allowed, url).toBe(true);
    }
    const sportsEvents = graph.filter((n) => n['@type'] === 'SportsEvent');
    expect(sportsEvents).toHaveLength(30);
    for (const event of sportsEvents) {
      expect(event.image).toEqual([SITE_OG_IMAGE_URL]);
      expect(event.offers).toBeUndefined();
    }
    const json = JSON.stringify(data);
    expect(json).not.toMatch(/"price":"(?!0")/);
    expect(json).not.toMatch(/rink-window\.vercel\.app/);
    expect(json).not.toContain('\u2014');
    expect(json).not.toContain('\u00b7');
  });

  it('honours a custom origin for reuse on other pages', () => {
    const custom = graphOf(buildStructuredData({ origin: 'https://example.test/' }));
    const tournament = custom.find((n) => n['@id'] === 'https://example.test/#tournament');
    expect(tournament?.image).toEqual(['https://example.test/og-card.png']);
    expect(gameEvents(custom)[0]['@id']).toBe('https://example.test/#game-g01');
    expect(gameEvents(custom)[0].image).toEqual(['https://example.test/og-card.png']);
  });

  it('serializes so that </script> and HTML comments can never break out of the script element', () => {
    const hostile = { name: '</script><script>alert(1)</script> <!-- & \u2028' };
    const serialized = serializeJsonLd(hostile);
    expect(serialized).not.toMatch(/[<>&\u2028\u2029]/);
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(serialized)).toEqual(hostile);

    const tag = buildJsonLdScriptTag(hostile);
    expect(tag.match(/<\/script>/g)).toHaveLength(1);
    expect(tag.endsWith('</script>')).toBe(true);

    const hostileGame: TournamentGame = {
      ...GAMES[0],
      away: { code: 'XSS', name: '</script><img src=x>', isTbd: false },
    };
    const graphTag = buildJsonLdScriptTag(buildStructuredData({ games: [hostileGame] }));
    expect(graphTag.match(/<\/script>/gi)).toHaveLength(1);
    expect(graphTag).not.toContain('<img');
  });
});

describe('static schedule overview HTML', () => {
  const html = buildScheduleOverviewHtml();
  const text = htmlText(html);

  it('is one semantic section with a heading and the tournament essentials', () => {
    expect(html.startsWith(`<section id="${PRERENDER_OVERVIEW_ID}"`)).toBe(true);
    expect(html.trim().endsWith('</section>')).toBe(true);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(text).toContain('2027 IIHF World Junior Championship');
    expect(text).toContain('Dec 26, 2026 to Jan 5, 2027');
    expect(text).toContain('Rogers Place');
    expect(text).toContain('Edmonton');
    expect(text).toContain('Marchant Crane Centrium');
    expect(text).toContain('Red Deer');
    expect(html).not.toMatch(/display\s*:\s*none|hidden|aria-hidden/);
  });

  it('names all 10 participating nations in visible text', () => {
    expect(listParticipatingNations()).toHaveLength(10);
    for (const name of NATION_NAMES) expect(text, name).toContain(name);
    expect(text).toContain('Participating nations (10)');
  });

  it('lists all 29 games with number, stage, matchup, venue, arena time, and exact UTC <time>', () => {
    const rows = html.match(/<tr id="game-g\d{2}">[\s\S]*?<\/tr>/g) ?? [];
    expect(rows).toHaveLength(29);
    GAMES.forEach((game, i) => {
      const row = rows[i];
      const cells = (row.match(/<td>([\s\S]*?)<\/td>/g) ?? []).map(htmlText);
      expect(cells[0]).toBe(String(game.gameNumber));
      expect(cells[1]).toBe(game.stageLabel);
      expect(cells[2]).toContain(describeMatchup(game));
      if (game.away.isTbd || game.home.isTbd) expect(cells[2]).toContain('TBD');
      else if (game.round === 'Relegation') expect(cells[2]).toBe(`${game.away.name} vs ${game.home.name} Winner stays in Top Division`);
      else expect(cells[2]).toBe(`${game.away.name} vs ${game.home.name}`);
      expect(cells[3]).toBe(`${game.venue.arena}, ${game.venue.city}, ${game.venue.province}`);
      expect(cells[4]).toBe(`${formatCalendarDate(game.arenaDate)}, ${game.arenaTimeLabel}`);
      expect(row).toContain(`<time datetime="${game.utcStart}">${formatUtcLabel(game.utcStart)}</time>`);
    });
  });

  it('is spoiler-free and follows the copy rules', () => {
    expect(text).not.toMatch(/\b(score|scores|wins|won|beat|defeated|result|results)\b/i);
    expect(text).not.toMatch(/\d+\s*-\s*\d+\s*(OT|SO|final)/i);
    expect(html).not.toContain('\u2014');
    expect(html).not.toContain('\u00b7');
  });

  it('HTML-escapes interpolated schedule text', () => {
    const hostileGame: TournamentGame = {
      ...GAMES[0],
      stageLabel: '<b>Stage</b> & "quoted"',
      away: { code: 'XSS', name: '<script>alert(1)</script>', isTbd: false },
    };
    const out = buildScheduleOverviewHtml({ games: [hostileGame], heading: 'A < B' });
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<b>Stage</b>');
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(out).toContain('&lt;b&gt;Stage&lt;/b&gt; &amp; &quot;quoted&quot;');
    expect(out).toContain('<h1 id="wjc-static-overview-title">A &lt; B</h1>');
    expect(escapeHtml(`'"<>&`)).toBe('&#39;&quot;&lt;&gt;&amp;');
  });
});

describe('index.html injection', () => {
  const built = injectPrerenderedHtml(INDEX_HTML);
  const head = built.slice(0, built.indexOf('</head>'));
  const body = built.slice(built.indexOf('<body>'));

  it('leaves the source index.html free of hand-copied schedule content', () => {
    expect(INDEX_HTML).toContain('<div id="root"></div>');
    expect(INDEX_HTML).not.toContain(PRERENDER_OVERVIEW_ID);
    expect(INDEX_HTML).not.toContain('application/ld+json');
  });

  it('puts the overview inside #root so createRoot replaces it on mount', () => {
    expect(body).toContain(`<div id="root"><section id="${PRERENDER_OVERVIEW_ID}"`);
    expect(body).toContain('</section></div>');
    expect(built.match(new RegExp(`id="${PRERENDER_OVERVIEW_ID}"`, 'g'))).toHaveLength(1);
    expect(htmlText(body)).toContain(htmlText(buildScheduleOverviewHtml()));
  });

  it('embeds exactly one parseable JSON-LD block in <head> with 29 game events', () => {
    expect(extractJsonLdBlocks(body)).toHaveLength(0);
    const blocks = extractJsonLdBlocks(head);
    expect(blocks).toHaveLength(1);
    const parsed = JSON.parse(blocks[0]) as Node;
    expect(gameEvents(graphOf(parsed))).toHaveLength(29);
    expect(parsed).toEqual(buildStructuredData());
  });

  it('hides the overview only once the head bootstrap marks <html> as JS-enabled', () => {
    // Served markup: the overview is readable without JS (no class on <html>, no unconditional hide).
    expect(built).toMatch(/<html lang="en" data-theme="light">/);
    const styles = [...head.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
    expect(styles).toHaveLength(1);
    const hideSelectors = styles[0]
      .split('}')
      .filter((rule) => /display\s*:\s*none|visibility\s*:\s*hidden/.test(rule))
      .map((rule) => rule.split('{')[0].trim());
    expect(hideSelectors).toEqual([`html.${PRERENDER_JS_CLASS} #${PRERENDER_OVERVIEW_ID}`]);
    expect(built.match(/display\s*:\s*none/g)).toHaveLength(1);
    // The bootstrap runs in <head>, i.e. before the overview is parsed or painted.
    expect(head).toContain(`document.documentElement.classList.add('${PRERENDER_JS_CLASS}')`);
    // The theme bootstrap script is preserved untouched.
    expect(head).toContain("window.localStorage.getItem('rink-window-theme')");
  });

  it('fails loudly instead of shipping an un-crawlable or double-injected shell', () => {
    expect(() => injectPrerenderedHtml(built)).toThrow(/already/);
    expect(() => injectPrerenderedHtml(INDEX_HTML.replace('<div id="root"></div>', ''))).toThrow(/root/);
    expect(() => injectPrerenderedHtml(INDEX_HTML.replace('</head>', ''))).toThrow(/head/);
  });

  it('keeps Venue data consistent with VENUES', () => {
    expect(Object.values(VENUES).map((v) => v.arena)).toEqual(['Rogers Place', 'Marchant Crane Centrium']);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAMES, TEAMS } from '../data/schedule';
import {
  buildGameEventUid,
  DEFAULT_REMINDER_MINUTES,
  formatIcsUtcStamp,
  parseIcsEvents,
} from './ics-core';
import {
  buildAllStaticFeeds,
  buildFeedHttpsUrl,
  buildFeedWebcalUrl,
  CANONICAL_SITE_ORIGIN,
  FEED_REFRESH_INTERVAL,
  getFeedPathForScope,
  getParticipatingNations,
} from './feeds';
import { buildServiceWorkerSource } from '../../vite/staticPublishPlugin';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

describe('static subscribable .ics feeds and PWA publishing', () => {
  it('generates and RFC 5545 validates all 11 static feeds (full tournament + 10 participating nations) with deterministic UIDs', () => {
    const nations = getParticipatingNations();
    expect(nations).toHaveLength(Object.keys(TEAMS).length);

    const feeds = buildAllStaticFeeds();
    expect(feeds).toHaveLength(1 + nations.length);

    const allFeed = feeds.find((f) => f.id === 'all');
    expect(allFeed).toBeDefined();
    expect(allFeed!.fileName).toBe('feeds/all.ics');
    expect(allFeed!.path).toBe('/feeds/all.ics');
    expect(allFeed!.games).toHaveLength(29);

    const encoder = new TextEncoder();

    for (const feed of feeds) {
      // Strict CRLF endings, no bare LF
      expect(feed.content.endsWith('\r\n')).toBe(true);
      expect(feed.content.replace(/\r\n/g, '')).not.toContain('\n');

      // 75-octet UTF-8 line folding on every raw line
      for (const line of feed.content.split('\r\n')) {
        expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
      }

      // Subscription calendar metadata
      const unfolded = feed.content.replace(/\r\n[ \t]/g, '');
      expect(unfolded).toContain(`X-WR-CALNAME:${feed.calendarName}`);
      expect(unfolded).toContain(`NAME:${feed.calendarName}`);
      expect(unfolded).toContain(`REFRESH-INTERVAL;VALUE=DURATION:${FEED_REFRESH_INTERVAL}`);
      expect(unfolded).toContain(`X-PUBLISHED-TTL:${FEED_REFRESH_INTERVAL}`);
      expect(unfolded).toContain(`URL:${CANONICAL_SITE_ORIGIN}${feed.path}`);

      // Strict RFC 5545 event parsing
      const parsed = parseIcsEvents(feed.content);
      expect(parsed).toHaveLength(feed.games.length);

      const seenUids = new Set<string>();
      parsed.forEach((ev, idx) => {
        const game = feed.games[idx];
        const expectedStart = new Date(game.utcStart);
        const expectedEnd = new Date(
          expectedStart.getTime() + game.durationMinutes * 60_000
        );
        expect(seenUids.has(ev.uid)).toBe(false);
        seenUids.add(ev.uid);
        expect(ev.uid).toBe(buildGameEventUid(game.gameNumber));
        expect(ev.dtStart).toBe(formatIcsUtcStamp(expectedStart));
        expect(ev.dtEnd).toBe(formatIcsUtcStamp(expectedEnd));
        expect(ev.alarmAction).toBe('DISPLAY');
        expect(ev.alarmTrigger).toBe(`-PT${DEFAULT_REMINDER_MINUTES}M`);
      });

      if (feed.nationCode) {
        const expectedGames = GAMES.filter(
          (g) => g.away.code === feed.nationCode || g.home.code === feed.nationCode
        );
        expect(parsed.map((event) => event.uid)).toEqual(
          expectedGames.map((game) => buildGameEventUid(game.gameNumber))
        );
        expect(expectedGames.filter((game) => game.round === 'Preliminary')).toHaveLength(4);
      }
    }
  });

  it('builds canonical HTTPS and webcal:// feed URLs across local HTTP and HTTPS preview origins', () => {
    expect(getFeedPathForScope('all')).toBe('/feeds/all.ics');
    expect(getFeedPathForScope('CAN')).toBe('/feeds/can.ics');
    expect(getFeedPathForScope('')).toBe('/feeds/all.ics');

    // Local HTTP preview falls back to canonical HTTPS origin
    const localHttps = buildFeedHttpsUrl('/feeds/all.ics', 'http://127.0.0.1:4173');
    expect(localHttps).toBe(`${CANONICAL_SITE_ORIGIN}/feeds/all.ics`);
    expect(buildFeedWebcalUrl(localHttps)).toBe(
      'webcal://worldjuniors.vercel.app/feeds/all.ics'
    );

    // HTTPS preview deployments preserve their own origin
    const previewHttps = buildFeedHttpsUrl(
      '/feeds/swe.ics',
      'https://rink-window-preview.vercel.app'
    );
    expect(previewHttps).toBe('https://rink-window-preview.vercel.app/feeds/swe.ics');
    expect(buildFeedWebcalUrl(previewHttps)).toBe(
      'webcal://rink-window-preview.vercel.app/feeds/swe.ics'
    );
  });

  it('configures vercel.json so static .ics feeds bypass SPA rewrites with text/calendar non-immutable headers and sw.js uses no-cache', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf8');
    const config = JSON.parse(raw) as {
      rewrites: { source: string; destination: string }[];
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };

    expect(config.rewrites).toHaveLength(1);
    const spaRewrite = config.rewrites[0];
    expect(spaRewrite.destination).toBe('/index.html');
    const spaRegex = new RegExp(`^${spaRewrite.source}$`);

    // SPA routes rewrite to /index.html
    expect(spaRegex.test('/')).toBe(true);
    expect(spaRegex.test('/schedule')).toBe(true);

    // Static feeds, service worker, manifest, and assets must NEVER rewrite to SPA HTML
    expect(spaRegex.test('/feeds/all.ics')).toBe(false);
    expect(spaRegex.test('/feeds/can.ics')).toBe(false);
    expect(spaRegex.test('/feeds/missing.ics')).toBe(false);
    expect(spaRegex.test('/custom.ics')).toBe(false);
    expect(spaRegex.test('/sw.js')).toBe(false);
    expect(spaRegex.test('/manifest.webmanifest')).toBe(false);
    expect(spaRegex.test('/icons/icon-192.png')).toBe(false);
    expect(spaRegex.test('/assets/index-abc.js')).toBe(false);
    expect(spaRegex.test('/fonts/source-sans-3-latin.woff2')).toBe(false);

    // Static .ics feed headers
    const feedHeaderRule = config.headers.find((h) => h.source.includes('ics'));
    expect(feedHeaderRule).toBeDefined();
    const feedHeaders = new Map(
      feedHeaderRule!.headers.map((h) => [h.key.toLowerCase(), h.value])
    );
    expect(feedHeaders.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(feedHeaders.get('cache-control')).toBeDefined();
    expect(feedHeaders.get('cache-control')!.toLowerCase()).not.toContain('immutable');
    expect(feedHeaders.get('cache-control')!.toLowerCase()).toContain('must-revalidate');

    // Service worker headers
    const swHeaderRule = config.headers.find((h) => h.source === '/sw.js');
    expect(swHeaderRule).toBeDefined();
    const swHeaders = new Map(
      swHeaderRule!.headers.map((h) => [h.key.toLowerCase(), h.value])
    );
    expect(swHeaders.get('cache-control')!.toLowerCase()).toContain('no-cache');

    // Manifest headers
    const manifestHeaderRule = config.headers.find(
      (h) => h.source === '/manifest.webmanifest'
    );
    expect(manifestHeaderRule).toBeDefined();
    const manifestHeaders = new Map(
      manifestHeaderRule!.headers.map((h) => [h.key.toLowerCase(), h.value])
    );
    expect(manifestHeaders.get('content-type')).toContain('application/manifest+json');
  });

  it('ships a valid web app manifest with verified PNG icons and a service worker that excludes .ics feeds from precache', () => {
    const manifestPath = path.join(REPO_ROOT, 'public/manifest.webmanifest');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      background_color: string;
      theme_color: string;
      icons: { src: string; sizes: string; type: string; purpose?: string }[];
    };

    expect(manifest.name).toBe('2027 World Juniors Schedule');
    expect(manifest.short_name).toBe('WJC 2027');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png');
      const diskPath = path.join(REPO_ROOT, 'public', icon.src.replace(/^\/+/, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
      const [expectedW, expectedH] = icon.sizes.split('x').map(Number);
      const dims = readPngDimensions(diskPath);
      expect(dims.width).toBe(expectedW);
      expect(dims.height).toBe(expectedH);
    }

    // Apple touch icon exists at 180x180
    const appleDims = readPngDimensions(
      path.join(REPO_ROOT, 'public/icons/apple-touch-icon.png')
    );
    expect(appleDims).toEqual({ width: 180, height: 180 });

    // Service worker generator excludes /feeds/* and *.ics from PRECACHE_URLS and fetches feeds network-first
    const sw = buildServiceWorkerSource(
      [
        '/',
        '/index.html',
        '/assets/index-test.js',
        '/fonts/source-sans-3-latin.woff2',
        '/feeds/all.ics',
        '/feeds/can.ics',
        '/sw.js',
      ],
      'deadbeef01'
    );
    expect(sw).toContain('rink-window-shell-deadbeef01');
    expect(sw).toContain('"/"');
    expect(sw).not.toContain('"/index.html"');
    expect(sw).not.toContain('"/feeds/all.ics"');
    expect(sw).not.toContain('"/feeds/can.ics"');
    expect(sw).not.toContain('"/sw.js"');
    expect(sw).toContain('toNonRedirectedResponse');
    expect(sw).toContain("isFeedRequest(url.pathname)");
    expect(sw).toContain("cache: 'no-cache'");
  });
});

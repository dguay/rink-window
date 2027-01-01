import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GAMES, TEAMS, type TournamentGame } from '../data/schedule';
import { SITE_ORIGIN } from './site';
import {
  BLUESKY_HASHTAGS,
  BLUESKY_MAX_GRAPHEMES,
  buildBlueskyPostRecord,
  computeBlueskyFacets,
  countGraphemes,
  createBlueskySession,
  formatBlueskyDailyPost,
  getArenaDateKey,
  parseBlueskyCliArgs,
  publishBlueskyPost,
  runBlueskyDailyCli,
  type BlueskyDailyPost,
  type FetchLike,
} from './bluesky';

const PRE_TOURNAMENT_PICKS_DAYS = ['2026-12-24', '2026-12-25'] as const;

const PRELIM_GAME_DAYS = [
  '2026-12-26',
  '2026-12-27',
  '2026-12-28',
  '2026-12-29',
  '2026-12-30',
  '2026-12-31',
] as const;

const PLAYOFF_GAME_DAYS = ['2027-01-02', '2027-01-04', '2027-01-05'] as const;

const ALL_GAME_DAYS = [...PRELIM_GAME_DAYS, ...PLAYOFF_GAME_DAYS] as const;

const REST_DAYS = ['2027-01-01', '2027-01-03'] as const;

const OUT_OF_WINDOW_AND_INVALID_DATES = [
  '2026-12-23',
  '2027-01-06',
  '2026-06-15',
  '2027-12-26',
  '2026-02-30',
  '2026-13-01',
  '',
  'not-a-date',
  '2026-12-26T14:00:00Z',
] as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function sliceUtf8Bytes(text: string, byteStart: number, byteEnd: number): string {
  return decoder.decode(encoder.encode(text).slice(byteStart, byteEnd));
}

function buildConfirmedPlayoffSchedule(): TournamentGame[] {
  const confirmedPairings: Record<string, [typeof TEAMS.CAN, typeof TEAMS.USA]> = {
    g21: [TEAMS.GER, TEAMS.NOR],
    g22: [TEAMS.CAN, TEAMS.SVK],
    g23: [TEAMS.USA, TEAMS.SUI],
    g24: [TEAMS.SWE, TEAMS.LAT],
    g25: [TEAMS.FIN, TEAMS.CZE],
    g26: [TEAMS.CAN, TEAMS.FIN],
    g27: [TEAMS.USA, TEAMS.SWE],
    g28: [TEAMS.FIN, TEAMS.SWE],
    g29: [TEAMS.CAN, TEAMS.USA],
  };

  return GAMES.map((game) => {
    const pairing = confirmedPairings[game.id];
    if (!pairing) return game;
    return {
      ...game,
      away: pairing[0],
      home: pairing[1],
    };
  });
}

function assertCopyHygieneAndFacets(post: BlueskyDailyPost) {
  expect(post.graphemeCount).toBe(countGraphemes(post.text));
  expect(post.graphemeCount).toBeLessThanOrEqual(BLUESKY_MAX_GRAPHEMES);

  // Copy hygiene: zero em dashes, zero middle dots, zero scores/spoilers, zero invented broadcast/ticket claims
  expect(post.text).not.toContain('\u2014');
  expect(post.text).not.toContain('\u00b7');
  expect(post.text).not.toMatch(/\b(score|scores|final|wins|won|defeated|beats|beat|spoiler)\b/i);
  expect(post.text).not.toMatch(
    /\b(tsn|espn|nhl network|broadcast|streaming|stream|watch on|tv|ticket|tickets)\b/i
  );

  // Links and hashtags present
  const expectedLinks = [post.scheduleUrl, post.picksUrl].filter(
    (value): value is string => value !== null
  );
  expect(expectedLinks.length).toBeGreaterThanOrEqual(1);
  for (const url of expectedLinks) {
    expect(post.text).toContain(url);
  }
  expect(post.text).toContain('#WorldJuniors');
  expect(post.text).toContain('#HockeySky');

  // Facets cover all links + both tags with exact UTF-8 byte slices
  expect(post.facets).toHaveLength(expectedLinks.length + BLUESKY_HASHTAGS.length);

  for (const url of expectedLinks) {
    const linkFacet = post.facets.find(
      (facet) =>
        facet.features[0]?.$type === 'app.bsky.richtext.facet#link' &&
        facet.features[0].uri === url
    );
    expect(linkFacet, `missing link facet for ${url}`).toBeDefined();
    expect(
      sliceUtf8Bytes(post.text, linkFacet!.index.byteStart, linkFacet!.index.byteEnd)
    ).toBe(url);
  }

  for (const tag of BLUESKY_HASHTAGS) {
    const tagFacet = post.facets.find(
      (facet) =>
        facet.features[0]?.$type === 'app.bsky.richtext.facet#tag' &&
        facet.features[0].tag === tag
    );
    expect(tagFacet, `missing tag facet for #${tag}`).toBeDefined();
    expect(
      sliceUtf8Bytes(post.text, tagFacet!.index.byteStart, tagFacet!.index.byteEnd)
    ).toBe(`#${tag}`);
  }
}

describe('Bluesky daily game-day post formatter', () => {
  it('returns null on rest days and on out-of-window or invalid dates', () => {
    for (const restDay of REST_DAYS) {
      expect(formatBlueskyDailyPost(restDay)).toBeNull();
    }
    for (const date of OUT_OF_WINDOW_AND_INVALID_DATES) {
      expect(formatBlueskyDailyPost(date)).toBeNull();
    }
  });

  it('deterministically formats all 9 tournament game days within 300 graphemes with valid facets and clean copy', () => {
    for (const day of ALL_GAME_DAYS) {
      const first = formatBlueskyDailyPost(day);
      const second = formatBlueskyDailyPost(day);

      expect(first, `expected post for game day ${day}`).not.toBeNull();
      expect(first).toEqual(second);

      const expectedGames = GAMES.filter((game) => game.arenaDate === day);
      expect(first!.games).toHaveLength(expectedGames.length);

      for (const game of expectedGames) {
        const expectedTime = game.arenaTimeLabel.replace(/\s*MDT$/i, '').trim();
        expect(first!.text).toContain(expectedTime);
        expect(first!.text).toContain(game.venue.shortArena);
        if (!game.away.isTbd && !game.home.isTbd) {
          expect(first!.text).toContain(`${game.away.code} vs ${game.home.code}`);
        }
      }

      expect(first!.text).toContain('(MDT)');
      expect(first!.scheduleUrl).toBe(`${SITE_ORIGIN}/?day=${day}`);
      if ((PRELIM_GAME_DAYS as readonly string[]).includes(day)) {
        expect(first!.picksUrl).toBe(`${SITE_ORIGIN}/picks`);
      } else {
        expect(first!.picksUrl).toBeNull();
      }
      assertCopyHygieneAndFacets(first!);
    }
  });

  it('formats Dec 24 and Dec 25 pre-tournament /picks posts within 300 graphemes with exact facets', () => {
    for (const day of PRE_TOURNAMENT_PICKS_DAYS) {
      const first = formatBlueskyDailyPost(day);
      const second = formatBlueskyDailyPost(day);

      expect(first, `expected pre-tournament picks post for ${day}`).not.toBeNull();
      expect(first).toEqual(second);
      expect(first!.kind).toBe('picks-preview');
      expect(first!.games).toEqual([]);
      expect(first!.picksUrl).toBe(`${SITE_ORIGIN}/picks`);
      assertCopyHygieneAndFacets(first!);
    }

    const dec24 = formatBlueskyDailyPost('2026-12-24')!;
    expect(dec24.scheduleUrl).toBeNull();
    expect(dec24.text).toBe(
      [
        '2027 World Juniors starts Dec 26 in Edmonton and Red Deer.',
        '',
        'Make your picks in 17 taps: order both groups, pick every playoff game, and share a picture or link to compare with friends. No account needed.',
        '',
        'https://worldjuniors.vercel.app/picks',
        '#WorldJuniors #HockeySky',
      ].join('\n')
    );

    const dec25 = formatBlueskyDailyPost('2026-12-25')!;
    expect(dec25.scheduleUrl).toBe(`${SITE_ORIGIN}/`);
    expect(dec25.text).toBe(
      [
        '2027 World Juniors starts tomorrow (Dec 26). Make your bracket picks before puck drop and send a link for friends to compare side by side.',
        '',
        'Picks: https://worldjuniors.vercel.app/picks',
        'Schedule: https://worldjuniors.vercel.app/',
        '#WorldJuniors #HockeySky',
      ].join('\n')
    );
  });

  it('formats opening day (Dec 26) with /picks link and the 5-game Jan 2 official slate cleanly', () => {
    const opening = formatBlueskyDailyPost('2026-12-26');
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe('game-day');
    expect(opening!.scheduleUrl).toBe(`${SITE_ORIGIN}/?day=2026-12-26`);
    expect(opening!.picksUrl).toBe(`${SITE_ORIGIN}/picks`);
    expect(opening!.text).toBe(
      [
        '2027 World Juniors, Sat Dec 26 (MDT)',
        '12:00 PM: CZE vs NOR, Rogers Place',
        '2:30 PM: SWE vs FIN, Centrium',
        '5:00 PM: CAN vs SUI, Rogers Place',
        '7:30 PM: USA vs GER, Centrium',
        '',
        'https://worldjuniors.vercel.app/?day=2026-12-26',
        'Picks: https://worldjuniors.vercel.app/picks',
        '#WorldJuniors #HockeySky',
      ].join('\n')
    );

    const jan2 = formatBlueskyDailyPost('2027-01-02');
    expect(jan2).not.toBeNull();
    expect(jan2!.kind).toBe('game-day');
    expect(jan2!.scheduleUrl).toBe(`${SITE_ORIGIN}/?day=2027-01-02`);
    expect(jan2!.picksUrl).toBeNull();
    expect(jan2!.games).toHaveLength(5);
    expect(jan2!.text).toBe(
      [
        '2027 World Juniors, Sat Jan 2 (MDT)',
        '10:00 AM Rel: GER vs NOR, Rogers Place',
        '12:00 PM QF1: FIN vs SUI, Centrium',
        '2:30 PM QF2: CZE vs SWE, Rogers Place',
        '5:00 PM QF3: USA vs LAT, Centrium',
        '7:30 PM QF4: CAN vs SVK, Rogers Place',
        '',
        'https://worldjuniors.vercel.app/?day=2027-01-02',
        '#WorldJuniors #HockeySky',
      ].join('\n')
    );
    expect(jan2!.graphemeCount).toBeLessThanOrEqual(BLUESKY_MAX_GRAPHEMES);
  });

  it('keeps the 5-game Jan 2 slate and all playoff days strictly within 300 graphemes with confirmed 3-letter team codes', () => {
    const confirmedGames = buildConfirmedPlayoffSchedule();

    for (const day of ['2027-01-02', '2027-01-04', '2027-01-05'] as const) {
      const post = formatBlueskyDailyPost(day, { games: confirmedGames });
      expect(post).not.toBeNull();
      assertCopyHygieneAndFacets(post!);
    }

    const jan2Confirmed = formatBlueskyDailyPost('2027-01-02', { games: confirmedGames })!;
    expect(jan2Confirmed.games).toHaveLength(5);
    expect(jan2Confirmed.graphemeCount).toBeLessThanOrEqual(BLUESKY_MAX_GRAPHEMES);
    expect(jan2Confirmed.text).toContain('10:00 AM Rel: GER vs NOR, Rogers Place');
    expect(jan2Confirmed.text).toContain('12:00 PM QF1: CAN vs SVK, Centrium');
    expect(jan2Confirmed.text).toContain('2:30 PM QF2: USA vs SUI, Rogers Place');
    expect(jan2Confirmed.text).toContain('5:00 PM QF3: SWE vs LAT, Centrium');
    expect(jan2Confirmed.text).toContain('7:30 PM QF4: FIN vs CZE, Rogers Place');

    const jan5Confirmed = formatBlueskyDailyPost('2027-01-05', { games: confirmedGames })!;
    expect(jan5Confirmed.text).toContain('3:30 PM Bronze: FIN vs SWE, Rogers Place');
    expect(jan5Confirmed.text).toContain('7:30 PM Gold: CAN vs USA, Rogers Place');
  });

  it('throws if a custom oversized game list would exceed the 300-grapheme ceiling', () => {
    const oversizedOrigin = `https://${'a'.repeat(120)}.example.com`;
    expect(() =>
      formatBlueskyDailyPost('2027-01-02', {
        games: buildConfirmedPlayoffSchedule(),
        origin: oversizedOrigin,
      })
    ).toThrow(/300 graphemes/);
  });

  it('computes accurate UTF-8 byte offsets even when preceding text contains multi-byte characters', () => {
    const url = 'https://worldjuniors.vercel.app/?day=2026-12-26';
    const text = `Česko vs Sverige 🏒\n${url}\n#WorldJuniors #HockeySky`;
    const facets = computeBlueskyFacets(text, url);

    expect(facets).toHaveLength(3);

    // UTF-16 code unit index differs from UTF-8 byte offset due to 'Č' (2 bytes) and '🏒' (4 bytes vs 2 UTF-16 units)
    const urlUtf16Index = text.indexOf(url);
    expect(facets[0].index.byteStart).toBeGreaterThan(urlUtf16Index);

    expect(sliceUtf8Bytes(text, facets[0].index.byteStart, facets[0].index.byteEnd)).toBe(url);
    expect(sliceUtf8Bytes(text, facets[1].index.byteStart, facets[1].index.byteEnd)).toBe(
      '#WorldJuniors'
    );
    expect(sliceUtf8Bytes(text, facets[2].index.byteStart, facets[2].index.byteEnd)).toBe(
      '#HockeySky'
    );
  });

  it('resolves the current arena date in America/Edmonton across UTC boundaries', () => {
    // 14:00 UTC on Dec 26 is morning in Edmonton (2026-12-26)
    expect(getArenaDateKey(new Date('2026-12-26T14:00:00Z'))).toBe('2026-12-26');
    // 01:30 UTC on Dec 27 is evening of Dec 26 in Edmonton
    expect(getArenaDateKey(new Date('2026-12-27T01:30:00Z'))).toBe('2026-12-26');
    // 14:00 UTC on Jan 1 is Jan 1 in Edmonton (rest day)
    expect(getArenaDateKey(new Date('2027-01-01T14:00:00Z'))).toBe('2027-01-01');
  });
});

describe('Bluesky AT Protocol client and CLI runner', () => {
  it('parses CLI flags and validates --date strictly', () => {
    expect(parseBlueskyCliArgs([])).toEqual({ date: undefined, dryRun: false, help: false });
    expect(parseBlueskyCliArgs(['--date', '2026-12-26', '--dry-run'])).toEqual({
      date: '2026-12-26',
      dryRun: true,
      help: false,
    });
    expect(parseBlueskyCliArgs(['--date=2027-01-02'])).toEqual({
      date: '2027-01-02',
      dryRun: false,
      help: false,
    });
    expect(() => parseBlueskyCliArgs(['--date', '2026-02-30'])).toThrow(/Invalid --date/);
    expect(() => parseBlueskyCliArgs(['--date'])).toThrow(/Missing value/);
    expect(() => parseBlueskyCliArgs(['--unknown'])).toThrow(/Unknown argument/);
  });

  it('authenticates via createSession and publishes via createRecord with valid payloads', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchMock: FetchLike = vi.fn(async (input, init) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      if (url.endsWith('/xrpc/com.atproto.server.createSession')) {
        return new Response(
          JSON.stringify({
            did: 'did:plc:example123',
            handle: 'wjc.bsky.social',
            accessJwt: 'jwt-secret-token',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/xrpc/com.atproto.repo.createRecord')) {
        return new Response(
          JSON.stringify({
            uri: 'at://did:plc:example123/app.bsky.feed.post/3ktest',
            cid: 'bafyreitest',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const session = await createBlueskySession({
      handle: '@wjc.bsky.social',
      appPassword: 'abcd-efgh-ijkl-mnop',
      fetchImpl: fetchMock,
    });
    expect(session.did).toBe('did:plc:example123');

    const post = formatBlueskyDailyPost('2026-12-26')!;
    const record = buildBlueskyPostRecord(post, '2026-12-26T14:00:00.000Z');
    const published = await publishBlueskyPost({
      session,
      record,
      fetchImpl: fetchMock,
    });
    expect(published.uri).toBe('at://did:plc:example123/app.bsky.feed.post/3ktest');

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://bsky.social/xrpc/com.atproto.server.createSession');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      identifier: 'wjc.bsky.social',
      password: 'abcd-efgh-ijkl-mnop',
    });

    expect(calls[1].url).toBe('https://bsky.social/xrpc/com.atproto.repo.createRecord');
    expect((calls[1].init.headers as Record<string, string>).Authorization).toBe(
      'Bearer jwt-secret-token'
    );
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      repo: 'did:plc:example123',
      collection: 'app.bsky.feed.post',
      record,
    });
  });

  it('fails clearly on non-2xx API responses without leaking credentials', async () => {
    const fetchMock: FetchLike = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: 'AuthenticationRequired', message: 'Invalid identifier or password' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
    );

    const out: string[] = [];
    const err: string[] = [];
    const code = await runBlueskyDailyCli({
      argv: ['--date', '2026-12-26'],
      env: {
        BLUESKY_HANDLE: 'wjc.bsky.social',
        BLUESKY_APP_PASSWORD: 'super-secret-password',
      },
      fetchImpl: fetchMock,
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
    });

    expect(code).toBe(1);
    expect(err.join('\n')).toContain('HTTP 401');
    expect(err.join('\n')).toContain('Invalid identifier or password');
    expect(err.join('\n')).not.toContain('super-secret-password');
    expect(out.join('\n')).not.toContain('super-secret-password');
  });

  it('supports --dry-run, rest days, out-of-window dates, and missing-credentials notice with zero network calls', async () => {
    const fetchMock: FetchLike = vi.fn(async () => {
      throw new Error('fetch should not be called');
    });

    // Dry run on pre-tournament /picks preview day without credentials
    const picksDryOut: string[] = [];
    const picksDryErr: string[] = [];
    const picksDryCode = await runBlueskyDailyCli({
      argv: ['--date', '2026-12-24', '--dry-run'],
      env: {},
      now: new Date('2026-12-24T14:00:00Z'),
      fetchImpl: fetchMock,
      stdout: (line) => picksDryOut.push(line),
      stderr: (line) => picksDryErr.push(line),
    });
    expect(picksDryCode).toBe(0);
    expect(picksDryErr).toEqual([]);
    expect(picksDryOut.join('\n')).toContain('picks preview post for 2026-12-24');
    expect(picksDryOut.join('\n')).toContain('https://worldjuniors.vercel.app/picks');

    // Dry run on game day without credentials
    const dryOut: string[] = [];
    const dryErr: string[] = [];
    const dryCode = await runBlueskyDailyCli({
      argv: ['--date', '2027-01-02', '--dry-run'],
      env: {},
      now: new Date('2027-01-02T14:00:00Z'),
      fetchImpl: fetchMock,
      stdout: (line) => dryOut.push(line),
      stderr: (line) => dryErr.push(line),
    });
    expect(dryCode).toBe(0);
    expect(dryErr).toEqual([]);
    expect(dryOut.join('\n')).toContain('10:00 AM Rel: GER vs NOR, Rogers Place');
    expect(dryOut.join('\n')).toContain('/300 graphemes');
    expect(dryOut.join('\n')).toContain('app.bsky.richtext.facet#link');
    expect(dryOut.join('\n')).toContain('app.bsky.richtext.facet#tag');

    // Rest day exits 0 cleanly
    const restOut: string[] = [];
    const restCode = await runBlueskyDailyCli({
      argv: ['--date', '2027-01-01'],
      env: {},
      fetchImpl: fetchMock,
      stdout: (line) => restOut.push(line),
      stderr: () => {},
    });
    expect(restCode).toBe(0);
    expect(restOut.join('\n')).toContain('rest day');

    // Out-of-window date exits 0 cleanly
    const outOfWindowOut: string[] = [];
    const outOfWindowCode = await runBlueskyDailyCli({
      argv: ['--date', '2026-12-20'],
      env: {},
      fetchImpl: fetchMock,
      stdout: (line) => outOfWindowOut.push(line),
      stderr: () => {},
    });
    expect(outOfWindowCode).toBe(0);
    expect(outOfWindowOut.join('\n')).toContain('outside');

    // Live mode with missing credentials logs clear setup notice without leaking partial secret
    const missingOut: string[] = [];
    const missingErr: string[] = [];
    const missingCode = await runBlueskyDailyCli({
      argv: ['--date', '2026-12-26'],
      env: { BLUESKY_HANDLE: 'partial-handle.bsky.social', BLUESKY_APP_PASSWORD: '' },
      fetchImpl: fetchMock,
      stdout: (line) => missingOut.push(line),
      stderr: (line) => missingErr.push(line),
    });
    expect(missingCode).toBe(0);
    expect(missingErr).toEqual([]);
    expect(missingOut.join('\n')).toContain('BLUESKY_APP_PASSWORD');
    expect(missingOut.join('\n')).toContain('App Password');
    expect(missingOut.join('\n')).not.toContain('partial-handle.bsky.social');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('wires the GitHub Actions workflow to the 14:00 UTC tournament schedule, manual dispatch, and secrets', () => {
    const workflowPath = path.resolve(
      __dirname,
      '../../.github/workflows/bluesky-daily-schedule.yml'
    );
    const yaml = fs.readFileSync(workflowPath, 'utf8');

    expect(yaml).toContain("cron: '0 14 24-31 12 *'");
    expect(yaml).toContain("cron: '0 14 1-5 1 *'");
    expect(yaml).toContain('workflow_dispatch:');
    expect(yaml).toContain('date:');
    expect(yaml).toContain('dry_run:');
    expect(yaml).toContain('secrets.BLUESKY_HANDLE');
    expect(yaml).toContain('secrets.BLUESKY_APP_PASSWORD');
    expect(yaml).toContain('node scripts/post-bluesky-daily.mjs');
  });
});

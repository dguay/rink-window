import { GAMES, TOURNAMENT_META, type TournamentGame } from '../data/schedule';
import { SITE_ORIGIN } from './site';

export const BLUESKY_WINDOW_START_DATE = '2026-12-24';
export const PICKS_PRE_TOURNAMENT_DATES = ['2026-12-24', '2026-12-25'] as const;
export const TOURNAMENT_START_DATE = '2026-12-26';
export const PRELIM_END_DATE = '2026-12-31';
export const TOURNAMENT_END_DATE = '2027-01-05';
export const BLUESKY_MAX_GRAPHEMES = 300;
export const BLUESKY_HASHTAGS = ['WorldJuniors', 'HockeySky'] as const;
export const DEFAULT_BLUESKY_SERVICE_URL = 'https://bsky.social';

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const utf8Encoder = new TextEncoder();
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface BlueskyFacetByteSlice {
  byteStart: number;
  byteEnd: number;
}

export interface BlueskyLinkFeature {
  $type: 'app.bsky.richtext.facet#link';
  uri: string;
}

export interface BlueskyTagFeature {
  $type: 'app.bsky.richtext.facet#tag';
  tag: string;
}

export type BlueskyFacetFeature = BlueskyLinkFeature | BlueskyTagFeature;

export interface BlueskyFacet {
  index: BlueskyFacetByteSlice;
  features: BlueskyFacetFeature[];
}

export interface BlueskyPostRecord {
  $type: 'app.bsky.feed.post';
  text: string;
  facets: BlueskyFacet[];
  langs: string[];
  createdAt: string;
}

export type BlueskyPostKind = 'picks-preview' | 'game-day';

export interface BlueskyDailyPost {
  kind: BlueskyPostKind;
  arenaDate: string;
  scheduleUrl: string | null;
  picksUrl: string | null;
  games: readonly TournamentGame[];
  text: string;
  graphemeCount: number;
  facets: BlueskyFacet[];
}

export interface FormatBlueskyDailyPostOptions {
  games?: readonly TournamentGame[];
  origin?: string;
}

export interface BlueskySession {
  did: string;
  handle: string;
  accessJwt: string;
}

export interface BlueskyCreateRecordResult {
  uri: string;
  cid: string;
}

export type FetchLike = typeof fetch;

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isWithinTournamentWindow(arenaDate: string): boolean {
  return (
    isValidIsoDate(arenaDate) &&
    arenaDate >= TOURNAMENT_START_DATE &&
    arenaDate <= TOURNAMENT_END_DATE
  );
}

export function getArenaDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TOURNAMENT_META.arenaTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const lookup = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${lookup('year')}-${lookup('month')}-${lookup('day')}`;
}

export function countGraphemes(text: string): number {
  let count = 0;
  for (const _segment of graphemeSegmenter.segment(text)) {
    count += 1;
  }
  return count;
}

export function utf8ByteOffset(text: string, charIndex: number): number {
  return utf8Encoder.encode(text.slice(0, charIndex)).byteLength;
}

function findWholeTokenCharStart(text: string, token: string): number {
  let fromIndex = 0;
  while (fromIndex <= text.length - token.length) {
    const idx = text.indexOf(token, fromIndex);
    if (idx === -1) return -1;
    const before = idx === 0 ? '' : text[idx - 1];
    const after = idx + token.length >= text.length ? '' : text[idx + token.length];
    const beforeOk = before === '' || /\s/.test(before);
    const afterOk = after === '' || /\s/.test(after);
    if (beforeOk && afterOk) {
      return idx;
    }
    fromIndex = idx + 1;
  }
  return -1;
}

export function computeBlueskyFacets(
  text: string,
  links: string | readonly string[],
  hashtags: readonly string[] = BLUESKY_HASHTAGS
): BlueskyFacet[] {
  const facets: BlueskyFacet[] = [];
  const linkList = typeof links === 'string' ? [links] : links;

  for (const url of linkList) {
    const urlCharStart = findWholeTokenCharStart(text, url);
    if (urlCharStart !== -1) {
      const byteStart = utf8ByteOffset(text, urlCharStart);
      const byteEnd = byteStart + utf8Encoder.encode(url).byteLength;
      facets.push({
        index: { byteStart, byteEnd },
        features: [
          {
            $type: 'app.bsky.richtext.facet#link',
            uri: url,
          },
        ],
      });
    }
  }

  for (const tag of hashtags) {
    const token = `#${tag}`;
    const tagCharStart = findWholeTokenCharStart(text, token);
    if (tagCharStart !== -1) {
      const byteStart = utf8ByteOffset(text, tagCharStart);
      const byteEnd = byteStart + utf8Encoder.encode(token).byteLength;
      facets.push({
        index: { byteStart, byteEnd },
        features: [
          {
            $type: 'app.bsky.richtext.facet#tag',
            tag,
          },
        ],
      });
    }
  }

  facets.sort((a, b) => a.index.byteStart - b.index.byteStart);
  return facets;
}

function formatArenaDateShort(arenaDate: string): string {
  const [year, month, day] = arenaDate.split('-').map(Number);
  const utcNoon = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = WEEKDAYS_SHORT[utcNoon.getUTCDay()];
  const monthShort = MONTHS_SHORT[utcNoon.getUTCMonth()];
  return `${weekday} ${monthShort} ${day}`;
}

function getPlayoffStagePrefix(game: TournamentGame): string | null {
  switch (game.round) {
    case 'Preliminary':
      return null;
    case 'Relegation':
      return 'Rel';
    case 'Quarterfinal': {
      const match = game.stageLabel.match(/(\d+)/);
      return match ? `QF${match[1]}` : 'QF';
    }
    case 'Semifinal': {
      const match = game.stageLabel.match(/(\d+)/);
      return match ? `SF${match[1]}` : 'SF';
    }
    case 'Bronze Medal':
      return 'Bronze';
    case 'Gold Medal':
      return 'Gold';
  }
}

function formatMatchupLabel(game: TournamentGame, stagePrefix: string | null): string {
  if (
    stagePrefix &&
    game.away.isTbd &&
    game.home.isTbd &&
    (game.home.code === 'TBD' || game.away.code === stagePrefix)
  ) {
    return 'TBD';
  }
  return `${game.away.code} vs ${game.home.code}`;
}

function formatGameLine(game: TournamentGame): string {
  const startTime = game.arenaTimeLabel.replace(/\s*MDT$/i, '').trim();
  const stagePrefix = getPlayoffStagePrefix(game);
  const matchup = formatMatchupLabel(game, stagePrefix);
  const venue = game.venue.shortArena;
  if (stagePrefix) {
    return `${startTime} ${stagePrefix}: ${matchup}, ${venue}`;
  }
  return `${startTime}: ${matchup}, ${venue}`;
}

export function buildDayScheduleUrl(arenaDate: string, origin: string = SITE_ORIGIN): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/?day=${arenaDate}`;
}

export function buildHomeScheduleUrl(origin: string = SITE_ORIGIN): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/`;
}

export function buildPicksUrl(origin: string = SITE_ORIGIN): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/picks`;
}

function isPicksPreviewDate(arenaDate: string): arenaDate is (typeof PICKS_PRE_TOURNAMENT_DATES)[number] {
  return (PICKS_PRE_TOURNAMENT_DATES as readonly string[]).includes(arenaDate);
}

function formatPicksPreviewPost(
  arenaDate: (typeof PICKS_PRE_TOURNAMENT_DATES)[number],
  origin: string
): BlueskyDailyPost {
  const picksUrl = buildPicksUrl(origin);
  const hashtagLine = BLUESKY_HASHTAGS.map((tag) => `#${tag}`).join(' ');

  let scheduleUrl: string | null = null;
  let links: string[];
  let lines: string[];

  if (arenaDate === '2026-12-24') {
    links = [picksUrl];
    lines = [
      `${TOURNAMENT_META.shortName} starts Dec 26 in Edmonton and Red Deer.`,
      '',
      'Make your picks in 17 taps: order both groups, pick every playoff game, and share a picture or link to compare with friends. No account needed.',
      '',
      picksUrl,
      hashtagLine,
    ];
  } else {
    scheduleUrl = buildHomeScheduleUrl(origin);
    links = [picksUrl, scheduleUrl];
    lines = [
      `${TOURNAMENT_META.shortName} starts tomorrow (Dec 26). Make your bracket picks before puck drop and send a link for friends to compare side by side.`,
      '',
      `Picks: ${picksUrl}`,
      `Schedule: ${scheduleUrl}`,
      hashtagLine,
    ];
  }

  const text = lines.join('\n');
  const graphemeCount = countGraphemes(text);
  if (graphemeCount > BLUESKY_MAX_GRAPHEMES) {
    throw new Error(
      `Generated Bluesky post for ${arenaDate} exceeds ${BLUESKY_MAX_GRAPHEMES} graphemes (${graphemeCount}).`
    );
  }

  return {
    kind: 'picks-preview',
    arenaDate,
    scheduleUrl,
    picksUrl,
    games: [],
    text,
    graphemeCount,
    facets: computeBlueskyFacets(text, links, BLUESKY_HASHTAGS),
  };
}

/**
 * Deterministically builds the spoiler-free Bluesky post for an arena date (`YYYY-MM-DD`):
 * - Dec 24 and Dec 25: pre-tournament `/picks` posts ahead of Boxing Day puck drop.
 * - Dec 26 to Dec 31: preliminary game-day slates with both the schedule link and `/picks`.
 * - Jan 2, Jan 4, Jan 5: playoff game-day slates with the schedule link.
 * Returns `null` on rest days (Jan 1 and Jan 3), dates outside Dec 24, 2026 to Jan 5, 2027,
 * or invalid date strings.
 */
export function formatBlueskyDailyPost(
  arenaDate: string,
  options: FormatBlueskyDailyPostOptions = {}
): BlueskyDailyPost | null {
  if (!isValidIsoDate(arenaDate)) {
    return null;
  }

  const origin = options.origin ?? SITE_ORIGIN;

  if (isPicksPreviewDate(arenaDate)) {
    return formatPicksPreviewPost(arenaDate, origin);
  }

  if (!isWithinTournamentWindow(arenaDate)) {
    return null;
  }

  const allGames = options.games ?? GAMES;
  const dayGames = allGames
    .filter((game) => game.arenaDate === arenaDate)
    .sort((a, b) => Date.parse(a.utcStart) - Date.parse(b.utcStart) || a.gameNumber - b.gameNumber);

  if (dayGames.length === 0) {
    return null;
  }

  const scheduleUrl = buildDayScheduleUrl(arenaDate, origin);
  const includePicksLink = arenaDate <= PRELIM_END_DATE;
  const picksUrl = includePicksLink ? buildPicksUrl(origin) : null;
  const header = `${TOURNAMENT_META.shortName}, ${formatArenaDateShort(arenaDate)} (MDT)`;
  const gameLines = dayGames.map(formatGameLine);
  const hashtagLine = BLUESKY_HASHTAGS.map((tag) => `#${tag}`).join(' ');

  const linkLines = picksUrl ? [scheduleUrl, `Picks: ${picksUrl}`] : [scheduleUrl];
  const text = [header, ...gameLines, '', ...linkLines, hashtagLine].join('\n');
  const graphemeCount = countGraphemes(text);

  if (graphemeCount > BLUESKY_MAX_GRAPHEMES) {
    throw new Error(
      `Generated Bluesky post for ${arenaDate} exceeds ${BLUESKY_MAX_GRAPHEMES} graphemes (${graphemeCount}).`
    );
  }

  const links = picksUrl ? [scheduleUrl, picksUrl] : [scheduleUrl];
  const facets = computeBlueskyFacets(text, links, BLUESKY_HASHTAGS);

  return {
    kind: 'game-day',
    arenaDate,
    scheduleUrl,
    picksUrl,
    games: dayGames,
    text,
    graphemeCount,
    facets,
  };
}

export function buildBlueskyPostRecord(
  post: BlueskyDailyPost,
  createdAt: Date | string = new Date()
): BlueskyPostRecord {
  const createdAtIso = createdAt instanceof Date ? createdAt.toISOString() : createdAt;
  return {
    $type: 'app.bsky.feed.post',
    text: post.text,
    facets: post.facets,
    langs: ['en'],
    createdAt: createdAtIso,
  };
}

function normalizeServiceUrl(serviceUrl: string = DEFAULT_BLUESKY_SERVICE_URL): string {
  return serviceUrl.replace(/\/+$/, '');
}

async function readApiErrorSummary(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw.trim()) {
      return response.statusText || 'Unknown error';
    }
    try {
      const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown };
      const code = typeof parsed.error === 'string' ? parsed.error : '';
      const message = typeof parsed.message === 'string' ? parsed.message : '';
      if (code && message) return `${code}: ${message}`;
      if (message) return message;
      if (code) return code;
    } catch {
      // Fall through to bounded raw snippet
    }
    return raw.trim().slice(0, 200);
  } catch {
    return response.statusText || 'Unknown error';
  }
}

export async function createBlueskySession(options: {
  handle: string;
  appPassword: string;
  serviceUrl?: string;
  fetchImpl?: FetchLike;
}): Promise<BlueskySession> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const serviceUrl = normalizeServiceUrl(options.serviceUrl);
  const identifier = options.handle.trim().replace(/^@+/, '');

  const response = await fetchImpl(`${serviceUrl}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      identifier,
      password: options.appPassword,
    }),
  });

  if (!response.ok) {
    const detail = await readApiErrorSummary(response);
    throw new Error(
      `Bluesky authentication failed (com.atproto.server.createSession HTTP ${response.status}): ${detail}`
    );
  }

  const payload = (await response.json()) as Partial<BlueskySession>;
  if (!payload.did || !payload.accessJwt) {
    throw new Error(
      'Bluesky authentication returned an incomplete session response (missing did or accessJwt).'
    );
  }

  return {
    did: payload.did,
    handle: payload.handle ?? identifier,
    accessJwt: payload.accessJwt,
  };
}

export async function publishBlueskyPost(options: {
  session: BlueskySession;
  record: BlueskyPostRecord;
  serviceUrl?: string;
  fetchImpl?: FetchLike;
}): Promise<BlueskyCreateRecordResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const serviceUrl = normalizeServiceUrl(options.serviceUrl);

  const response = await fetchImpl(`${serviceUrl}/xrpc/com.atproto.repo.createRecord`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.session.accessJwt}`,
    },
    body: JSON.stringify({
      repo: options.session.did,
      collection: 'app.bsky.feed.post',
      record: options.record,
    }),
  });

  if (!response.ok) {
    const detail = await readApiErrorSummary(response);
    throw new Error(
      `Bluesky post publish failed (com.atproto.repo.createRecord HTTP ${response.status}): ${detail}`
    );
  }

  const payload = (await response.json()) as Partial<BlueskyCreateRecordResult>;
  if (!payload.uri || !payload.cid) {
    throw new Error(
      'Bluesky post publish returned an incomplete response (missing uri or cid).'
    );
  }

  return {
    uri: payload.uri,
    cid: payload.cid,
  };
}

export interface ParsedCliArgs {
  date?: string;
  dryRun: boolean;
  help: boolean;
}

export function parseBlueskyCliArgs(argv: readonly string[]): ParsedCliArgs {
  let date: string | undefined;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--date') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --date (expected YYYY-MM-DD).');
      }
      date = next;
      i += 1;
      continue;
    }
    if (arg.startsWith('--date=')) {
      const value = arg.slice('--date='.length);
      if (!value) {
        throw new Error('Missing value for --date (expected YYYY-MM-DD).');
      }
      date = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (date !== undefined && !isValidIsoDate(date)) {
    throw new Error(`Invalid --date value "${date}". Expected a valid YYYY-MM-DD calendar date.`);
  }

  return { date, dryRun, help };
}

export const CLI_USAGE = [
  'Usage: node scripts/post-bluesky-daily.mjs [--date YYYY-MM-DD] [--dry-run]',
  '',
  'Options:',
  '  --date YYYY-MM-DD  Arena date in America/Edmonton (defaults to today)',
  '  --dry-run          Print generated post, grapheme count, and facets without posting',
  '  -h, --help         Show this help message',
  '',
  'Environment (required for live posting):',
  '  BLUESKY_HANDLE        Bluesky handle (e.g. youraccount.bsky.social)',
  '  BLUESKY_APP_PASSWORD  Bluesky App Password from Settings -> App passwords',
].join('\n');

export interface RunBlueskyCliOptions {
  argv: readonly string[];
  env?: Readonly<Record<string, string | undefined>>;
  now?: Date;
  fetchImpl?: FetchLike;
  games?: readonly TournamentGame[];
  origin?: string;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export async function runBlueskyDailyCli(options: RunBlueskyCliOptions): Promise<number> {
  const env = options.env ?? {};
  const now = options.now ?? new Date();
  const stdout = options.stdout ?? ((line: string) => console.log(line));
  const stderr = options.stderr ?? ((line: string) => console.error(line));

  let parsed: ParsedCliArgs;
  try {
    parsed = parseBlueskyCliArgs(options.argv);
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    stderr(CLI_USAGE);
    return 1;
  }

  if (parsed.help) {
    stdout(CLI_USAGE);
    return 0;
  }

  const arenaDate = parsed.date ?? getArenaDateKey(now);
  const post = formatBlueskyDailyPost(arenaDate, {
    games: options.games,
    origin: options.origin,
  });

  if (!post) {
    const reason = isWithinTournamentWindow(arenaDate)
      ? 'rest day with no scheduled games'
      : `outside the ${TOURNAMENT_META.shortName} posting window (${BLUESKY_WINDOW_START_DATE} to ${TOURNAMENT_END_DATE})`;
    stdout(`Skipping Bluesky post for ${arenaDate}: ${reason}.`);
    return 0;
  }

  const record = buildBlueskyPostRecord(post, now);
  const postLabel = post.kind === 'picks-preview' ? 'picks preview post' : 'game-day post';

  if (parsed.dryRun) {
    const summaryPrefix =
      post.kind === 'picks-preview'
        ? `[dry-run] Bluesky ${postLabel} for ${post.arenaDate} (${post.graphemeCount}/${BLUESKY_MAX_GRAPHEMES} graphemes):`
        : `[dry-run] Bluesky ${postLabel} for ${post.arenaDate} (${post.games.length} ${post.games.length === 1 ? 'game' : 'games'}, ${post.graphemeCount}/${BLUESKY_MAX_GRAPHEMES} graphemes):`;
    stdout(summaryPrefix);
    stdout('');
    stdout(post.text);
    stdout('');
    stdout('AT Protocol record:');
    stdout(JSON.stringify(record, null, 2));
    return 0;
  }

  const handle = env.BLUESKY_HANDLE?.trim() ?? '';
  const appPassword = env.BLUESKY_APP_PASSWORD?.trim() ?? '';
  const missingVars: string[] = [];
  if (!handle) missingVars.push('BLUESKY_HANDLE');
  if (!appPassword) missingVars.push('BLUESKY_APP_PASSWORD');

  if (missingVars.length > 0) {
    const summary =
      `Bluesky posting skipped for ${post.arenaDate}: missing ${missingVars.join(' and ')}. ` +
      'Create a Bluesky App Password (Settings -> Privacy and security -> App passwords) and ' +
      'configure BLUESKY_HANDLE and BLUESKY_APP_PASSWORD as environment variables or GitHub ' +
      'Actions repository secrets. Run with --dry-run to preview the post without credentials.';
    if (env.GITHUB_ACTIONS === 'true') {
      stdout(`::notice::${summary}`);
    } else {
      stdout(`Setup notice: ${summary}`);
    }
    return 0;
  }

  try {
    const serviceUrl = env.BLUESKY_SERVICE_URL?.trim() || DEFAULT_BLUESKY_SERVICE_URL;
    const session = await createBlueskySession({
      handle,
      appPassword,
      serviceUrl,
      fetchImpl: options.fetchImpl,
    });
    const result = await publishBlueskyPost({
      session,
      record,
      serviceUrl,
      fetchImpl: options.fetchImpl,
    });
    stdout(
      `Published Bluesky ${postLabel} for ${post.arenaDate} (${post.graphemeCount}/${BLUESKY_MAX_GRAPHEMES} graphemes): ${result.uri}`
    );
    return 0;
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

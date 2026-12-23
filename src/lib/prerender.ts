import {
  GAMES,
  TEAMS,
  TOURNAMENT_META,
  VENUES,
  type TeamSlot,
  type TournamentGame,
  type VenueInfo,
} from '../data/schedule';
import { getGameMatchupDisplay } from './matchup';
import {
  buildCanonicalUrl,
  SITE_DESCRIPTION,
  SITE_OG_IMAGE_PATH,
  SITE_ORIGIN,
  SITE_SOCIAL_TITLE,
} from './site';

/**
 * Build-time pre-rendered, crawlable schedule content for `index.html`.
 *
 * `vite/staticPublishPlugin.ts` calls `injectPrerenderedHtml` from `transformIndexHtml`, so the
 * served document carries a static, spoiler-free schedule overview inside `#root` plus one
 * schema.org JSON-LD `@graph` in `<head>` on first byte, without running JavaScript.
 *
 * With JavaScript enabled, an inline head script tags `<html>` with `PRERENDER_JS_CLASS` before
 * the body is parsed, and `PRERENDER_STYLE` hides the overview, so it never paints. React's
 * `createRoot` then replaces the children of `#root` on its first commit, which removes the
 * overview from the DOM (and from the accessibility tree). Without JavaScript the overview is
 * the readable page.
 *
 * Every function here is pure (no DOM, no Node APIs), so later pages can reuse the generators
 * with a different game list, origin, or heading.
 */

export const PRERENDER_OVERVIEW_ID = 'wjc-static-overview';
export const PRERENDER_JS_CLASS = 'wjc-js';
export const ROOT_CONTAINER_MARKUP = '<div id="root"></div>';

export const TOURNAMENT_ID_FRAGMENT = '#tournament';
export const WEB_APPLICATION_ID_FRAGMENT = '#webapp';

export const ARENA_TIME_ZONE_LABEL = 'Edmonton, MDT, UTC-6';
export const SCHEMA = 'https://schema.org';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------------------------------------------------------------------------
// Escaping
// ---------------------------------------------------------------------------

/** Escapes text for HTML element content and double- or single-quoted attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serializes structured data for an inline `<script type="application/ld+json">` block.
 * `<`, `>`, `&`, U+2028 and U+2029 are written as JSON unicode escapes, so the payload can never
 * close the script element (`</script>`) or open an HTML comment, and still parses to the same value.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// ---------------------------------------------------------------------------
// Formatting helpers (deterministic, no locale or host timezone dependence)
// ---------------------------------------------------------------------------

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** `2026-12-26` to `Sat, Dec 26, 2026` (calendar date, no timezone math). */
export function formatCalendarDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new Error(`Invalid calendar date: ${isoDate}`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]}, ${MONTHS[month - 1]} ${day}, ${year}`;
}

/** Canonical ISO-8601 UTC timestamp without milliseconds, e.g. `2026-12-26T20:30:00Z`. */
export function toIsoUtc(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** ISO-8601 UTC end time: `utcStart` plus `durationMinutes`. */
export function getGameEndUtc(game: Pick<TournamentGame, 'utcStart' | 'durationMinutes'>): string {
  const start = Date.parse(game.utcStart);
  if (Number.isNaN(start)) throw new Error(`Invalid utcStart: ${game.utcStart}`);
  return toIsoUtc(new Date(start + game.durationMinutes * 60_000));
}

/** `2027-01-05T01:30:00Z` to `Tue, Jan 5, 2027, 01:30 UTC`. */
export function formatUtcLabel(utcStart: string): string {
  const date = new Date(utcStart);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid utcStart: ${utcStart}`);
  const isoDate = `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
  return `${formatCalendarDate(isoDate)}, ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
}

/** Arena reference time from `arenaDate` + `arenaTimeLabel`, e.g. `Sat, Dec 26, 2026, 12:00 PM MDT`. */
export function formatArenaTimeLabel(game: Pick<TournamentGame, 'arenaDate' | 'arenaTimeLabel'>): string {
  return `${formatCalendarDate(game.arenaDate)}, ${game.arenaTimeLabel}`;
}

// ---------------------------------------------------------------------------
// Schedule-derived facts
// ---------------------------------------------------------------------------

export interface ParticipatingNation {
  team: TeamSlot;
  group: string | null;
}

/** All seeded nations in `teams` order, with their preliminary group derived from `games`. */
export function listParticipatingNations(
  games: readonly TournamentGame[] = GAMES,
  teams: Record<string, TeamSlot> = TEAMS
): ParticipatingNation[] {
  return Object.values(teams)
    .filter((team) => !team.isTbd)
    .map((team) => {
      const groupGame = games.find(
        (g) => g.group !== null && (g.away.code === team.code || g.home.code === team.code)
      );
      return { team, group: groupGame?.group ?? null };
    });
}

/** Unique venues in `venues` order. */
export function listVenues(venues: Record<string, VenueInfo> = VENUES): VenueInfo[] {
  return Object.values(venues);
}

/** Human-readable, spoiler-free matchup, flagging unseeded playoff slots as TBD. */
export function describeMatchup(game: TournamentGame): string {
  const { headline } = getGameMatchupDisplay(game);
  const hasTbd = game.away.isTbd || game.home.isTbd;
  return hasTbd && !/\bTBD\b/.test(headline) ? `${headline} (Teams TBD)` : headline;
}

/** Note shown under unseeded playoff matchups (how the slot is decided), or null. */
export function describeBracketNote(game: TournamentGame): string | null {
  return getGameMatchupDisplay(game).bracketNote;
}

export function formatVenue(venue: VenueInfo): string {
  return `${venue.arena}, ${venue.city}, ${venue.province}`;
}

// ---------------------------------------------------------------------------
// Static overview HTML
// ---------------------------------------------------------------------------

export interface ScheduleOverviewOptions {
  games?: readonly TournamentGame[];
  teams?: Record<string, TeamSlot>;
  venues?: Record<string, VenueInfo>;
  heading?: string;
  /** Optional crawlable links (e.g. per-team landing pages) listed after the games table. */
  pageLinks?: readonly OverviewLink[];
}

export interface OverviewLink {
  /** Same-origin clean URL path such as `/canada`. */
  href: string;
  label: string;
}

/** `<h2>` plus a list of same-origin links, or an empty string when there are none. */
export function buildOverviewLinksHtml(heading: string, links: readonly OverviewLink[]): string {
  if (links.length === 0) return '';
  const items = links
    .map((link) => `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`)
    .join('');
  return `<h2>${escapeHtml(heading)}</h2>\n<ul>${items}</ul>`;
}

function buildGameRow(game: TournamentGame): string {
  const note = describeBracketNote(game);
  const matchup = note
    ? `${escapeHtml(describeMatchup(game))}<br /><small>${escapeHtml(note)}</small>`
    : escapeHtml(describeMatchup(game));
  return [
    `<tr id="${escapeHtml(`game-${game.id}`)}">`,
    `<td>${game.gameNumber}</td>`,
    `<td>${escapeHtml(game.stageLabel)}</td>`,
    `<td>${matchup}</td>`,
    `<td>${escapeHtml(formatVenue(game.venue))}</td>`,
    `<td>${escapeHtml(formatArenaTimeLabel(game))}</td>`,
    `<td><time datetime="${escapeHtml(game.utcStart)}">${escapeHtml(formatUtcLabel(game.utcStart))}</time></td>`,
    '</tr>',
  ].join('');
}

/**
 * Semantic, spoiler-free overview of the tournament: dates, venues, nations, and every scheduled
 * puck drop in arena reference time and UTC. Returns a single `<section>` element string.
 */
export function buildScheduleOverviewHtml(options: ScheduleOverviewOptions = {}): string {
  const games = [...(options.games ?? GAMES)].sort((a, b) => a.gameNumber - b.gameNumber);
  const nations = listParticipatingNations(games, options.teams ?? TEAMS);
  const venues = listVenues(options.venues ?? VENUES);
  const heading = options.heading ?? `${TOURNAMENT_META.name} schedule`;
  const titleId = `${PRERENDER_OVERVIEW_ID}-title`;

  const groups = new Map<string, string[]>();
  const ungrouped: string[] = [];
  for (const { team, group } of nations) {
    if (group) {
      groups.set(group, [...(groups.get(group) ?? []), team.name]);
    } else {
      ungrouped.push(team.name);
    }
  }
  const nationItems = [
    ...[...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([group, names]) => `<li><strong>${escapeHtml(group)}:</strong> ${escapeHtml(names.join(', '))}</li>`),
    ...ungrouped.map((name) => `<li>${escapeHtml(name)}</li>`),
  ];

  const venueItems = venues.map(
    (venue) =>
      `<li>${escapeHtml(venue.arena)}, ${escapeHtml(venue.city)}, ${escapeHtml(venue.province)}, Canada</li>`
  );

  const intro =
    `The ${TOURNAMENT_META.name} runs ${TOURNAMENT_META.dateSpan} in ${TOURNAMENT_META.hostCities}, Canada. ` +
    `${nations.length} nations play ${games.length} scheduled games at ${venues.map((v) => `${v.arena} in ${v.city}`).join(' and ')}.`;

  return [
    `<section id="${PRERENDER_OVERVIEW_ID}" aria-labelledby="${titleId}">`,
    `<h1 id="${titleId}">${escapeHtml(heading)}</h1>`,
    `<p>${escapeHtml(intro)}</p>`,
    `<p>${escapeHtml(
      `Every puck drop below is listed in arena time (${ARENA_TIME_ZONE_LABEL}) and in UTC. ` +
        'Turn on JavaScript to see each game converted to your own timezone automatically.'
    )}</p>`,
    '<h2>Tournament dates</h2>',
    `<p>${escapeHtml(TOURNAMENT_META.dateSpan)}</p>`,
    '<h2>Venues</h2>',
    `<ul>${venueItems.join('')}</ul>`,
    `<h2>Participating nations (${nations.length})</h2>`,
    `<ul>${nationItems.join('')}</ul>`,
    `<h2>All ${games.length} games</h2>`,
    '<table>',
    `<caption>${escapeHtml(`${TOURNAMENT_META.shortName} schedule: ${games.length} scheduled puck drops, spoiler-free`)}</caption>`,
    '<thead><tr>',
    '<th scope="col">Game</th>',
    '<th scope="col">Stage</th>',
    '<th scope="col">Matchup</th>',
    '<th scope="col">Venue</th>',
    `<th scope="col">${escapeHtml(`Arena time (${ARENA_TIME_ZONE_LABEL})`)}</th>`,
    '<th scope="col">UTC</th>',
    '</tr></thead>',
    `<tbody>${games.map(buildGameRow).join('')}</tbody>`,
    '</table>',
    '<p><a href="/feeds/all.ics">Download the full schedule as an .ics calendar file</a></p>',
    buildOverviewLinksHtml('Team schedules and calendar feeds', options.pageLinks ?? []),
    `<p><small>${escapeHtml(TOURNAMENT_META.sourceAttribution)}</small></p>`,
    '</section>',
  ]
    .filter(Boolean)
    .join('\n');
}

// ---------------------------------------------------------------------------
// JSON-LD structured data
// ---------------------------------------------------------------------------

export interface StructuredDataOptions {
  games?: readonly TournamentGame[];
  teams?: Record<string, TeamSlot>;
  venues?: Record<string, VenueInfo>;
  origin?: string;
}

type JsonLdNode = Record<string, unknown>;

export function buildGameEventId(game: Pick<TournamentGame, 'id'>, origin: string = SITE_ORIGIN): string {
  return `${buildCanonicalUrl('/', origin)}#game-${game.id}`;
}

export function buildPlace(venue: VenueInfo, origin: string = SITE_ORIGIN): JsonLdNode {
  return {
    '@type': 'Place',
    '@id': `${buildCanonicalUrl('/', origin)}#venue-${venue.id}`,
    name: venue.arena,
    address: {
      '@type': 'PostalAddress',
      addressLocality: venue.city,
      addressRegion: venue.province,
      addressCountry: 'CA',
    },
  };
}

/** schema.org `SportsTeam` for a seeded nation (with a stable `@id`) or an unseeded TBD slot. */
export function buildTeam(slot: TeamSlot, origin: string = SITE_ORIGIN): JsonLdNode {
  if (slot.isTbd) {
    return {
      '@type': 'SportsTeam',
      name: `TBD (${slot.name})`,
      ...(slot.bracketNote ? { description: slot.bracketNote } : {}),
    };
  }
  return {
    '@type': 'SportsTeam',
    '@id': `${buildCanonicalUrl('/', origin)}#team-${slot.code.toLowerCase()}`,
    name: slot.name,
    sport: 'Ice hockey',
  };
}

/** Official tournament organizer (`Organization`), shared across every `SportsEvent`. */
export function buildOrganizer(): JsonLdNode {
  return {
    '@type': 'Organization',
    name: TOURNAMENT_META.organizerName,
    url: TOURNAMENT_META.organizerUrl,
  };
}

/** e.g. `Group B Preliminary: Czechia vs Norway, 2027 World Juniors Game 1`. */
export function buildGameEventName(game: TournamentGame): string {
  const matchup = describeMatchup(game);
  const withStage = matchup.includes(game.stageLabel) ? matchup : `${game.stageLabel}: ${matchup}`;
  return `${withStage}, ${TOURNAMENT_META.shortName} Game ${game.gameNumber}`;
}

/**
 * One schema.org `SportsEvent` for a single scheduled game.
 *
 * Includes `image`, `organizer` and `performer` (mirroring the `SportsTeam` competitors) for
 * Google's Event parser; `offers` is intentionally omitted because this schedule companion does
 * not sell tickets and paid arena games must not be marked up with fabricated prices or `$0`.
 */
export function buildGameEvent(game: TournamentGame, origin: string = SITE_ORIGIN): JsonLdNode {
  const description = [
    `${game.stageLabel}, game ${game.gameNumber} of the ${TOURNAMENT_META.name}.`,
    `Puck drop ${formatArenaTimeLabel(game)} at ${game.venue.arena}, ${game.venue.city}.`,
    describeBracketNote(game) ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const awayTeam = buildTeam(game.away, origin);
  const homeTeam = buildTeam(game.home, origin);

  return {
    '@type': 'SportsEvent',
    '@id': buildGameEventId(game, origin),
    name: buildGameEventName(game),
    description,
    sport: 'Ice hockey',
    image: [buildCanonicalUrl(SITE_OG_IMAGE_PATH, origin)],
    startDate: game.utcStart,
    endDate: getGameEndUtc(game),
    duration: `PT${game.durationMinutes}M`,
    eventStatus: `${SCHEMA}/EventScheduled`,
    eventAttendanceMode: `${SCHEMA}/OfflineEventAttendanceMode`,
    location: buildPlace(game.venue, origin),
    organizer: buildOrganizer(),
    performer: [awayTeam, homeTeam],
    awayTeam,
    homeTeam,
    superEvent: { '@id': `${buildCanonicalUrl('/', origin)}${TOURNAMENT_ID_FRAGMENT}` },
  };
}

/** `@id` of the tournament `SportsEvent`, shared by every page's JSON-LD. */
export function buildTournamentId(origin: string = SITE_ORIGIN): string {
  return `${buildCanonicalUrl('/', origin)}${TOURNAMENT_ID_FRAGMENT}`;
}

/**
 * The tournament-level `SportsEvent`: dates spanning every game, all venues, every seeded nation
 * as a competitor and every game as a `subEvent`. Identical on `/` and on every landing page.
 */
export function buildTournamentEvent(options: StructuredDataOptions = {}): JsonLdNode {
  const origin = options.origin ?? SITE_ORIGIN;
  const rootUrl = buildCanonicalUrl('/', origin);
  const games = [...(options.games ?? GAMES)].sort((a, b) => a.gameNumber - b.gameNumber);
  if (games.length === 0) throw new Error('Structured data requires at least one game');
  const nations = listParticipatingNations(games, options.teams ?? TEAMS);
  const venues = listVenues(options.venues ?? VENUES);
  const competitors = nations.map(({ team }) => buildTeam(team, origin));

  const startTimes = games.map((g) => Date.parse(g.utcStart));
  const endTimes = games.map((g) => Date.parse(getGameEndUtc(g)));

  return {
    '@type': 'SportsEvent',
    '@id': buildTournamentId(origin),
    name: TOURNAMENT_META.name,
    alternateName: TOURNAMENT_META.shortName,
    description: `${TOURNAMENT_META.name} in ${TOURNAMENT_META.hostCities}, Canada: ${nations.length} nations, ${games.length} scheduled games, ${TOURNAMENT_META.dateSpan}.`,
    sport: 'Ice hockey',
    url: rootUrl,
    sameAs: TOURNAMENT_META.sourceUrl,
    image: [buildCanonicalUrl(SITE_OG_IMAGE_PATH, origin)],
    startDate: toIsoUtc(new Date(Math.min(...startTimes))),
    endDate: toIsoUtc(new Date(Math.max(...endTimes))),
    eventStatus: `${SCHEMA}/EventScheduled`,
    eventAttendanceMode: `${SCHEMA}/OfflineEventAttendanceMode`,
    location: venues.map((venue) => buildPlace(venue, origin)),
    organizer: buildOrganizer(),
    competitor: competitors,
    performer: competitors,
    subEvent: games.map((game) => ({ '@id': buildGameEventId(game, origin) })),
  };
}

/**
 * The full schema.org `@graph`: one `WebApplication`, one tournament `SportsEvent`, and one
 * `SportsEvent` per game, all identified under the canonical origin.
 */
export function buildStructuredData(options: StructuredDataOptions = {}): JsonLdNode {
  const origin = options.origin ?? SITE_ORIGIN;
  const rootUrl = buildCanonicalUrl('/', origin);
  const games = [...(options.games ?? GAMES)].sort((a, b) => a.gameNumber - b.gameNumber);
  const tournament = buildTournamentEvent({ ...options, games, origin });
  const tournamentId = buildTournamentId(origin);

  const webApplication: JsonLdNode = {
    '@type': 'WebApplication',
    '@id': `${rootUrl}${WEB_APPLICATION_ID_FRAGMENT}`,
    name: SITE_SOCIAL_TITLE,
    url: rootUrl,
    description: SITE_DESCRIPTION,
    applicationCategory: 'SportsApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires a modern web browser with JavaScript enabled',
    inLanguage: 'en',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'CAD' },
    about: { '@id': tournamentId },
  };

  return {
    '@context': SCHEMA,
    '@graph': [webApplication, tournament, ...games.map((game) => buildGameEvent(game, origin))],
  };
}

/** A complete, safely escaped `<script type="application/ld+json">` element. */
export function buildJsonLdScriptTag(data: unknown = buildStructuredData()): string {
  return `<script type="application/ld+json">${serializeJsonLd(data)}</script>`;
}

// ---------------------------------------------------------------------------
// Head assets and index.html injection
// ---------------------------------------------------------------------------

/**
 * Head-only bootstrap: marks `<html>` as JS-capable before `<body>` is parsed, so the overview
 * is hidden before first paint whenever the app is going to render. Crawlers and no-JS readers
 * never run it and see the overview.
 */
export const PRERENDER_BOOTSTRAP_SCRIPT = `<script>document.documentElement.classList.add('${PRERENDER_JS_CLASS}');</script>`;

/** Readable no-JS styling (theme tokens with fallbacks) plus the JS-enabled hide rule. */
export const PRERENDER_STYLE = [
  '<style>',
  `html.${PRERENDER_JS_CLASS} #${PRERENDER_OVERVIEW_ID}{display:none}`,
  `#${PRERENDER_OVERVIEW_ID}{max-width:72rem;margin:0 auto;padding:1.5rem 1rem 3rem;color:var(--ink-primary,#0d1726)}`,
  `#${PRERENDER_OVERVIEW_ID} h1{font-size:1.75rem;line-height:1.2;margin:0 0 .75rem}`,
  `#${PRERENDER_OVERVIEW_ID} h2{font-size:1.2rem;margin:1.5rem 0 .5rem}`,
  `#${PRERENDER_OVERVIEW_ID} table{width:100%;border-collapse:collapse;font-size:.9rem}`,
  `#${PRERENDER_OVERVIEW_ID} caption{text-align:left;font-weight:600;padding:0 0 .5rem}`,
  `#${PRERENDER_OVERVIEW_ID} th,#${PRERENDER_OVERVIEW_ID} td{text-align:left;vertical-align:top;padding:.4rem .5rem;border-bottom:1px solid var(--border-subtle,#cbd5e1)}`,
  `#${PRERENDER_OVERVIEW_ID} small{color:var(--ink-muted,#475569)}`,
  `#${PRERENDER_OVERVIEW_ID} a{color:var(--accent-cobalt,#1d4ed8)}`,
  '</style>',
].join('');

export interface PrerenderOptions extends ScheduleOverviewOptions {
  origin?: string;
  /** Pre-built overview `<section>` (e.g. a landing page); defaults to the full schedule overview. */
  overviewHtml?: string;
  /** Pre-built JSON-LD payload (e.g. a landing page graph); defaults to `buildStructuredData()`. */
  structuredData?: unknown;
}

/**
 * Injects the bootstrap script, overview styles and JSON-LD before `</head>`, and the overview
 * into the empty `#root` container. Throws if `index.html` lacks either anchor or was already
 * pre-rendered, so the build fails loudly instead of shipping an un-crawlable shell.
 */
export function injectPrerenderedHtml(html: string, options: PrerenderOptions = {}): string {
  if (html.includes(`id="${PRERENDER_OVERVIEW_ID}"`)) {
    throw new Error('index.html already contains the pre-rendered schedule overview');
  }
  const rootCount = html.split(ROOT_CONTAINER_MARKUP).length - 1;
  if (rootCount !== 1) {
    throw new Error(`Expected exactly one empty ${ROOT_CONTAINER_MARKUP} in index.html, found ${rootCount}`);
  }
  const headCloseCount = html.split('</head>').length - 1;
  if (headCloseCount !== 1) {
    throw new Error(`Expected exactly one </head> in index.html, found ${headCloseCount}`);
  }

  const headAssets = [
    PRERENDER_BOOTSTRAP_SCRIPT,
    PRERENDER_STYLE,
    buildJsonLdScriptTag(
      options.structuredData ??
        buildStructuredData({
          games: options.games,
          teams: options.teams,
          venues: options.venues,
          origin: options.origin,
        })
    ),
  ].join('\n    ');
  const overview = options.overviewHtml ?? buildScheduleOverviewHtml(options);
  if (!overview.startsWith(`<section id="${PRERENDER_OVERVIEW_ID}"`)) {
    // The no-flicker hide rule in PRERENDER_STYLE targets this id; anything else would paint.
    throw new Error(`Pre-rendered overview must be a <section id="${PRERENDER_OVERVIEW_ID}">`);
  }

  return html
    .replace('</head>', () => `  ${headAssets}\n  </head>`)
    .replace(ROOT_CONTAINER_MARKUP, () => `<div id="root">${overview}</div>`);
}

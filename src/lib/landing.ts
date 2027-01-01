import { GAMES, TOURNAMENT_META, type TeamSlot, type TournamentGame, type VenueInfo } from '../data/schedule';
import {
  buildFeedHttpsUrl,
  buildFeedWebcalUrl,
  getStaticFeedDefinitions,
  type StaticFeedDefinition,
} from './feeds';
import { PICKS_COPY } from '../picks/copy';
import {
  getCalendarLandingRoute,
  getPicksLandingRoute,
  listLandingRoutes,
  listNationLandingRoutes,
  type CalendarLandingRoute,
  type LandingRoute,
  type NationLandingRoute,
  type PicksLandingRoute,
} from './landingRoutes';
import {
  ARENA_TIME_ZONE_LABEL,
  buildGameEvent,
  buildOverviewLinksHtml,
  buildTeam,
  buildTournamentEvent,
  buildTournamentId,
  escapeHtml,
  formatCalendarDate,
  formatUtcLabel,
  formatVenue,
  injectPrerenderedHtml,
  listParticipatingNations,
  PRERENDER_OVERVIEW_ID,
  SCHEMA,
  type OverviewLink,
} from './prerender';
import { buildCanonicalUrl, SITE_ORIGIN } from './site';

/**
 * Build-time clean-URL landing pages: one per participating nation (`/canada`, `/usa`, ...) plus
 * `/calendar` and `/picks`. Each page is the final `index.html` (same hashed bundle) with its own head
 * metadata, a scoped JSON-LD `@graph`, and a crawlable, spoiler-free overview inside `#root`
 * that React replaces on mount, exactly like the root page from `prerender.ts`.
 *
 * Pure functions only; `vite/staticPublishPlugin.ts` writes the results to `dist/<slug>.html`.
 */

type JsonLdNode = Record<string, unknown>;

export interface LandingPageMeta {
  title: string;
  description: string;
  socialTitle: string;
  socialDescription: string;
}

export interface LandingPage {
  route: LandingRoute;
  /** Absolute canonical URL without trailing slash, e.g. `https://worldjuniors.vercel.app/canada`. */
  canonicalUrl: string;
  meta: LandingPageMeta;
  /** The feed this page offers (the nation's feed, or the all-games feed for `/calendar` and `/picks`). */
  feed: StaticFeedDefinition;
  /** Games described by the page's table and JSON-LD. */
  games: readonly TournamentGame[];
  overviewHtml: string;
  structuredData: JsonLdNode;
}

export interface GeneratedLandingFile {
  fileName: string;
  path: string;
  html: string;
}

// ---------------------------------------------------------------------------
// Shared facts
// ---------------------------------------------------------------------------

function sortGames(games: readonly TournamentGame[]): TournamentGame[] {
  return [...games].sort((a, b) => a.gameNumber - b.gameNumber);
}

function getFeedForNation(code: string): StaticFeedDefinition {
  const feed = getStaticFeedDefinitions().find((f) => f.nationCode === code);
  if (!feed) throw new Error(`No static feed for nation ${code}`);
  return feed;
}

function getAllGamesFeed(): StaticFeedDefinition {
  const feed = getStaticFeedDefinitions().find((f) => f.nationCode === null);
  if (!feed) throw new Error('No all-games static feed');
  return feed;
}

/** Venues in first-use order, each with how many of `games` it hosts. */
export function summarizeVenues(
  games: readonly TournamentGame[]
): { venue: VenueInfo; count: number }[] {
  const byId = new Map<string, { venue: VenueInfo; count: number }>();
  for (const game of sortGames(games)) {
    const entry = byId.get(game.venue.id) ?? { venue: game.venue, count: 0 };
    entry.count += 1;
    byId.set(game.venue.id, entry);
  }
  return [...byId.values()];
}

/** `Edmonton`, or `Edmonton and Red Deer`. */
function joinCities(games: readonly TournamentGame[]): string {
  const cities = [...new Set(summarizeVenues(games).map(({ venue }) => venue.city))];
  if (cities.length <= 1) return cities[0] ?? '';
  return `${cities.slice(0, -1).join(', ')} and ${cities[cities.length - 1]}`;
}

function pluralGames(count: number): string {
  return `${count} ${count === 1 ? 'game' : 'games'}`;
}

function getOpponent(game: TournamentGame, code: string): TeamSlot {
  return game.away.code === code ? game.home : game.away;
}

/** Clean-URL links to every landing page (and optionally `/`), for overviews and navigation. */
export function buildLandingNavLinks(options: { excludePath?: string; includeHome?: boolean } = {}): OverviewLink[] {
  const links: OverviewLink[] = listLandingRoutes()
    .filter((route) => route.path !== options.excludePath)
    .map((route) => ({
      href: route.path,
      label:
        route.kind === 'nation'
          ? `${route.team.name} schedule and calendar`
          : route.kind === 'calendar'
            ? 'Calendar feeds for every team'
            : PICKS_COPY.navLabel,
    }));
  if (options.includeHome) {
    links.push({ href: '/', label: `Full ${TOURNAMENT_META.shortName} schedule` });
  }
  return links;
}

function buildSubscribeLinksHtml(feed: StaticFeedDefinition, origin: string, subject: string): string {
  const httpsUrl = buildFeedHttpsUrl(feed.path, origin);
  const webcalUrl = buildFeedWebcalUrl(httpsUrl);
  return [
    '<ul>',
    `<li><a href="${escapeHtml(webcalUrl)}">${escapeHtml(`Subscribe to ${subject} in your calendar app`)}</a></li>`,
    `<li><a href="${escapeHtml(httpsUrl)}" download>${escapeHtml(`Download ${subject} as an .ics file`)}</a></li>`,
    '</ul>',
  ].join('');
}

function buildVenueSummaryItems(games: readonly TournamentGame[]): string[] {
  return summarizeVenues(games).map(
    ({ venue, count }) => `<li>${escapeHtml(`${formatVenue(venue)}: ${pluralGames(count)}`)}</li>`
  );
}

function openSection(heading: string): string[] {
  const titleId = `${PRERENDER_OVERVIEW_ID}-title`;
  return [
    `<section id="${PRERENDER_OVERVIEW_ID}" aria-labelledby="${titleId}">`,
    `<h1 id="${titleId}">${escapeHtml(heading)}</h1>`,
  ];
}

function closeSection(): string[] {
  return [`<p><small>${escapeHtml(TOURNAMENT_META.sourceAttribution)}</small></p>`, '</section>'];
}

function buildWebPageNode(
  canonicalUrl: string,
  meta: LandingPageMeta,
  about: readonly string[]
): JsonLdNode {
  return {
    '@type': 'WebPage',
    '@id': `${canonicalUrl}#webpage`,
    url: canonicalUrl,
    name: meta.title,
    description: meta.description,
    inLanguage: 'en',
    about: about.map((id) => ({ '@id': id })),
  };
}

// ---------------------------------------------------------------------------
// Nation pages
// ---------------------------------------------------------------------------

export function buildNationLandingMeta(team: TeamSlot, games: readonly TournamentGame[]): LandingPageMeta {
  const cities = joinCities(games);
  const count = pluralGames(games.length);
  return {
    title: `${team.name} Schedule: ${TOURNAMENT_META.shortName} in Your Timezone`,
    description: `All ${games.length} scheduled ${team.name} ${games.length === 1 ? 'game' : 'games'} at the ${TOURNAMENT_META.shortName} in ${cities}, converted to your local timezone, with .ics downloads and a live calendar feed.`,
    socialTitle: `${team.name} at the ${TOURNAMENT_META.shortName}: Schedule in Your Timezone`,
    socialDescription: `Puck drops for ${team.name} at the ${TOURNAMENT_META.shortName} in ${cities} (${count}), converted to your local timezone. Subscribe in your calendar.`,
  };
}

function buildNationGameRow(game: TournamentGame, team: TeamSlot): string {
  const opponent = getOpponent(game, team.code);
  return [
    `<tr id="${escapeHtml(`game-${game.id}`)}">`,
    `<td>${game.gameNumber}</td>`,
    `<td>${escapeHtml(formatCalendarDate(game.arenaDate))}</td>`,
    `<td>${escapeHtml(game.arenaTimeLabel)}</td>`,
    `<td><time datetime="${escapeHtml(game.utcStart)}">${escapeHtml(formatUtcLabel(game.utcStart))}</time></td>`,
    `<td>${escapeHtml(opponent.name)}</td>`,
    `<td>${escapeHtml(game.stageLabel)}</td>`,
    `<td>${escapeHtml(formatVenue(game.venue))}</td>`,
    '</tr>',
  ].join('');
}

export function buildNationOverviewHtml(
  route: NationLandingRoute,
  games: readonly TournamentGame[],
  feed: StaticFeedDefinition,
  origin: string = SITE_ORIGIN
): string {
  const { team } = route;
  const sorted = sortGames(games);
  if (sorted.length === 0) throw new Error(`No scheduled games for ${team.code}`);
  const group = listParticipatingNations(GAMES).find((n) => n.team.code === team.code)?.group;
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  const intro =
    `${team.name} plays ${sorted.length} scheduled ${sorted.length === 1 ? 'game' : 'games'} at the ` +
    `${TOURNAMENT_META.name} (${TOURNAMENT_META.dateSpan}) in ${joinCities(sorted)}, Alberta, Canada.` +
    (group ? ` Preliminary group: ${group}.` : '');

  return [
    ...openSection(`${team.name} schedule at the ${TOURNAMENT_META.shortName}`),
    `<p>${escapeHtml(intro)}</p>`,
    `<p>${escapeHtml(
      `Every puck drop below is listed in arena time (${ARENA_TIME_ZONE_LABEL}) and in UTC. ` +
        'Turn on JavaScript to see each game converted to your own timezone automatically.'
    )}</p>`,
    '<h2>Dates and venues</h2>',
    '<ul>',
    `<li>${escapeHtml(`First game: ${formatCalendarDate(first.arenaDate)}, ${first.arenaTimeLabel}`)}</li>`,
    `<li>${escapeHtml(`Last scheduled game: ${formatCalendarDate(last.arenaDate)}, ${last.arenaTimeLabel}`)}</li>`,
    ...buildVenueSummaryItems(sorted),
    '</ul>',
    `<h2>${escapeHtml(`${team.name} matchups (${pluralGames(sorted.length)})`)}</h2>`,
    '<table>',
    `<caption>${escapeHtml(`${team.name} at the ${TOURNAMENT_META.shortName}: ${pluralGames(sorted.length)}, spoiler-free`)}</caption>`,
    '<thead><tr>',
    '<th scope="col">Game</th>',
    '<th scope="col">Date</th>',
    `<th scope="col">${escapeHtml(`Arena time (${ARENA_TIME_ZONE_LABEL})`)}</th>`,
    '<th scope="col">UTC</th>',
    '<th scope="col">Opponent</th>',
    '<th scope="col">Stage</th>',
    '<th scope="col">Venue</th>',
    '</tr></thead>',
    `<tbody>${sorted.map((game) => buildNationGameRow(game, team)).join('')}</tbody>`,
    '</table>',
    `<p>${escapeHtml(
      'Playoff matchups are updated when officially announced. Unconfirmed matchups appear as bracket slots on the'
    )} <a href="/">${escapeHtml(`full ${TOURNAMENT_META.shortName} schedule`)}</a>.</p>`,
    `<h2>${escapeHtml(`Subscribe to the ${team.name} calendar`)}</h2>`,
    buildSubscribeLinksHtml(feed, origin, `the ${team.name} schedule`),
    `<p><a href="/calendar">${escapeHtml('Calendar feeds for every team and the full tournament')}</a></p>`,
    buildOverviewLinksHtml(
      'More schedules',
      buildLandingNavLinks({ excludePath: route.path, includeHome: true })
    ),
    ...closeSection(),
  ].join('\n');
}

export function buildNationStructuredData(
  route: NationLandingRoute,
  games: readonly TournamentGame[],
  meta: LandingPageMeta,
  origin: string = SITE_ORIGIN
): JsonLdNode {
  const canonicalUrl = buildCanonicalUrl(route.path, origin);
  const team: JsonLdNode = { ...buildTeam(route.team, origin), url: canonicalUrl };
  const tournament = buildTournamentEvent({ origin });
  return {
    '@context': SCHEMA,
    '@graph': [
      buildWebPageNode(canonicalUrl, meta, [String(team['@id']), buildTournamentId(origin)]),
      tournament,
      team,
      ...sortGames(games).map((game) => buildGameEvent(game, origin)),
    ],
  };
}

export function buildNationLandingPage(
  route: NationLandingRoute,
  origin: string = SITE_ORIGIN
): LandingPage {
  const feed = getFeedForNation(route.team.code);
  const games = sortGames(feed.games);
  const meta = buildNationLandingMeta(route.team, games);
  return {
    route,
    canonicalUrl: buildCanonicalUrl(route.path, origin),
    meta,
    feed,
    games,
    overviewHtml: buildNationOverviewHtml(route, games, feed, origin),
    structuredData: buildNationStructuredData(route, games, meta, origin),
  };
}

// ---------------------------------------------------------------------------
// Calendar page
// ---------------------------------------------------------------------------

export function buildCalendarLandingMeta(games: readonly TournamentGame[] = GAMES): LandingPageMeta {
  return {
    title: `${TOURNAMENT_META.shortName} Calendar: Subscribe to Every Game or One Team`,
    description: `Subscribe to all ${games.length} games of the ${TOURNAMENT_META.shortName}, or just your team, with spoiler-free live calendar feeds for Apple, Google and Outlook.`,
    socialTitle: `${TOURNAMENT_META.shortName} Calendar Feeds for Every Team`,
    socialDescription: `Add every ${TOURNAMENT_META.shortName} puck drop, or just your team's games, to Apple, Google or Outlook calendar with spoiler-free live feeds.`,
  };
}

export function buildCalendarOverviewHtml(
  route: CalendarLandingRoute = getCalendarLandingRoute(),
  origin: string = SITE_ORIGIN
): string {
  const feeds = getStaticFeedDefinitions();
  const nationRoutes = new Map(listNationLandingRoutes().map((r) => [r.team.code, r]));
  const allGames = sortGames(GAMES);

  const rows = feeds.map((feed) => {
    const httpsUrl = buildFeedHttpsUrl(feed.path, origin);
    const webcalUrl = buildFeedWebcalUrl(httpsUrl);
    const nationRoute = feed.nationCode ? nationRoutes.get(feed.nationCode) : undefined;
    const name = feed.nationCode
      ? (nationRoute?.team.name ?? feed.nationCode)
      : `Full tournament`;
    const pageLink = nationRoute
      ? `<a href="${escapeHtml(nationRoute.path)}">${escapeHtml(`${name} schedule`)}</a>`
      : `<a href="/">${escapeHtml('Full schedule')}</a>`;
    return [
      `<tr id="${escapeHtml(`feed-${feed.id}`)}">`,
      `<th scope="row">${escapeHtml(name)}</th>`,
      `<td>${feed.games.length}</td>`,
      `<td><a href="${escapeHtml(webcalUrl)}">${escapeHtml(`Subscribe to ${name}`)}</a></td>`,
      `<td><a href="${escapeHtml(httpsUrl)}" download>${escapeHtml(`Download ${name} (.ics)`)}</a></td>`,
      `<td>${pageLink}</td>`,
      '</tr>',
    ].join('');
  });

  const intro =
    `Subscribe once and every puck drop of the ${TOURNAMENT_META.name} lands in your calendar app, ` +
    `shown in your own timezone. Pick the full tournament (${pluralGames(allGames.length)}) or a single team. ` +
    'Feeds are spoiler-free and refresh automatically as playoff matchups are seeded.';

  return [
    ...openSection(`${TOURNAMENT_META.shortName} calendar feeds`),
    `<p>${escapeHtml(intro)}</p>`,
    '<h2>Dates and venues</h2>',
    '<ul>',
    `<li>${escapeHtml(`Tournament dates: ${TOURNAMENT_META.dateSpan}`)}</li>`,
    ...buildVenueSummaryItems(allGames),
    '</ul>',
    `<h2>${escapeHtml(`Every feed (${feeds.length})`)}</h2>`,
    '<table>',
    `<caption>${escapeHtml(`${TOURNAMENT_META.shortName} calendar feeds: subscribe or download`)}</caption>`,
    '<thead><tr>',
    '<th scope="col">Feed</th>',
    '<th scope="col">Games</th>',
    '<th scope="col">Subscribe</th>',
    '<th scope="col">Download</th>',
    '<th scope="col">Schedule</th>',
    '</tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
    '<h2>How to subscribe</h2>',
    '<ul>',
    `<li>${escapeHtml('Apple Calendar: open a Subscribe link above and confirm.')}</li>`,
    `<li>${escapeHtml('Google Calendar: copy a Download link, then choose Other calendars, From URL, and paste it.')}</li>`,
    `<li>${escapeHtml('Outlook: copy a Download link, then choose Add calendar, Subscribe from web, and paste it.')}</li>`,
    '</ul>',
    buildOverviewLinksHtml(
      'Team schedules',
      buildLandingNavLinks({ excludePath: route.path, includeHome: true })
    ),
    ...closeSection(),
  ].join('\n');
}

export function buildCalendarStructuredData(
  route: CalendarLandingRoute,
  meta: LandingPageMeta,
  origin: string = SITE_ORIGIN
): JsonLdNode {
  const canonicalUrl = buildCanonicalUrl(route.path, origin);
  return {
    '@context': SCHEMA,
    '@graph': [
      buildWebPageNode(canonicalUrl, meta, [buildTournamentId(origin)]),
      buildTournamentEvent({ origin }),
      ...sortGames(GAMES).map((game) => buildGameEvent(game, origin)),
    ],
  };
}

export function buildCalendarLandingPage(
  route: CalendarLandingRoute = getCalendarLandingRoute(),
  origin: string = SITE_ORIGIN
): LandingPage {
  const meta = buildCalendarLandingMeta();
  return {
    route,
    canonicalUrl: buildCanonicalUrl(route.path, origin),
    meta,
    feed: getAllGamesFeed(),
    games: sortGames(GAMES),
    overviewHtml: buildCalendarOverviewHtml(route, origin),
    structuredData: buildCalendarStructuredData(route, meta, origin),
  };
}

// ---------------------------------------------------------------------------
// Picks page
// ---------------------------------------------------------------------------

export function buildPicksOverviewHtml(route: PicksLandingRoute = getPicksLandingRoute()): string {
  return [
    ...openSection(PICKS_COPY.heading),
    `<p>${escapeHtml(PICKS_COPY.intro)}</p>`,
    '<h2>How it works</h2>',
    '<ol>',
    ...PICKS_COPY.howTo.map((step) => `<li>${escapeHtml(step)}</li>`),
    '</ol>',
    '<h2>The groups</h2>',
    '<ul>',
    ...['Group A', 'Group B'].map((group) => {
      const names = listParticipatingNations()
        .filter((nation) => nation.group === group)
        .map((nation) => nation.team.name);
      return `<li>${escapeHtml(`${group}: ${names.join(', ')}`)}</li>`;
    }),
    '</ul>',
    '<p>Turn on JavaScript to make your picks.</p>',
    buildOverviewLinksHtml(
      'Schedules',
      buildLandingNavLinks({ excludePath: route.path, includeHome: true })
    ),
    ...closeSection(),
  ].join('\n');
}

export function buildPicksStructuredData(
  route: PicksLandingRoute,
  meta: LandingPageMeta,
  origin: string = SITE_ORIGIN
): JsonLdNode {
  const canonicalUrl = buildCanonicalUrl(route.path, origin);
  return {
    '@context': SCHEMA,
    '@graph': [
      buildWebPageNode(canonicalUrl, meta, [buildTournamentId(origin)]),
      buildTournamentEvent({ origin }),
    ],
  };
}

export function buildPicksLandingPage(
  route: PicksLandingRoute = getPicksLandingRoute(),
  origin: string = SITE_ORIGIN
): LandingPage {
  const { title, description, socialTitle, socialDescription } = PICKS_COPY;
  const meta: LandingPageMeta = { title, description, socialTitle, socialDescription };
  return {
    route,
    canonicalUrl: buildCanonicalUrl(route.path, origin),
    meta,
    feed: getAllGamesFeed(),
    games: sortGames(GAMES),
    overviewHtml: buildPicksOverviewHtml(route),
    structuredData: buildPicksStructuredData(route, meta, origin),
  };
}

// ---------------------------------------------------------------------------
// All pages and HTML assembly
// ---------------------------------------------------------------------------

export function buildLandingPages(origin: string = SITE_ORIGIN): LandingPage[] {
  return listLandingRoutes().map((route) => {
    if (route.kind === 'nation') return buildNationLandingPage(route, origin);
    return route.kind === 'calendar'
      ? buildCalendarLandingPage(route, origin)
      : buildPicksLandingPage(route, origin);
  });
}

interface HeadReplacement {
  label: string;
  pattern: RegExp;
  markup: string;
}

function replaceExactlyOnce(html: string, { label, pattern, markup }: HeadReplacement): string {
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const count = (html.match(global) ?? []).length;
  if (count !== 1) {
    throw new Error(`Expected exactly one ${label} in index.html, found ${count}`);
  }
  return html.replace(pattern, () => markup);
}

function metaPattern(attr: 'name' | 'property', key: string): RegExp {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`<meta\\s+${attr}="${escapedKey}"\\s+content="[^"]*"\\s*\\/?>`);
}

/**
 * Rewrites the page-specific head tags of the final `index.html` (title, description, canonical,
 * Open Graph and Twitter title/description/url), then injects the page's JSON-LD and overview
 * with the same bootstrap and no-flicker styles as `/`. Throws if any anchor is missing or
 * duplicated, so a template change fails the build instead of shipping a wrong canonical.
 */
export function buildLandingPageHtml(baseHtml: string, page: LandingPage): string {
  const { meta, canonicalUrl } = page;
  const attr = (value: string) => escapeHtml(value);
  const replacements: HeadReplacement[] = [
    { label: '<title>', pattern: /<title>[\s\S]*?<\/title>/, markup: `<title>${escapeHtml(meta.title)}</title>` },
    {
      label: 'meta description',
      pattern: metaPattern('name', 'description'),
      markup: `<meta name="description" content="${attr(meta.description)}" />`,
    },
    {
      label: 'canonical link',
      pattern: /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
      markup: `<link rel="canonical" href="${attr(canonicalUrl)}" />`,
    },
    {
      label: 'og:url',
      pattern: metaPattern('property', 'og:url'),
      markup: `<meta property="og:url" content="${attr(canonicalUrl)}" />`,
    },
    {
      label: 'og:title',
      pattern: metaPattern('property', 'og:title'),
      markup: `<meta property="og:title" content="${attr(meta.socialTitle)}" />`,
    },
    {
      label: 'og:description',
      pattern: metaPattern('property', 'og:description'),
      markup: `<meta property="og:description" content="${attr(meta.socialDescription)}" />`,
    },
    {
      label: 'twitter:title',
      pattern: metaPattern('name', 'twitter:title'),
      markup: `<meta name="twitter:title" content="${attr(meta.socialTitle)}" />`,
    },
    {
      label: 'twitter:description',
      pattern: metaPattern('name', 'twitter:description'),
      markup: `<meta name="twitter:description" content="${attr(meta.socialDescription)}" />`,
    },
  ];
  const withHead = replacements.reduce(replaceExactlyOnce, baseHtml);
  return injectPrerenderedHtml(withHead, {
    overviewHtml: page.overviewHtml,
    structuredData: page.structuredData,
  });
}

/** Every landing page as `{ fileName, path, html }`, built from the final `index.html`. */
export function buildLandingHtmlFiles(
  baseHtml: string,
  origin: string = SITE_ORIGIN
): GeneratedLandingFile[] {
  return buildLandingPages(origin).map((page) => ({
    fileName: page.route.fileName,
    path: page.route.path,
    html: buildLandingPageHtml(baseHtml, page),
  }));
}

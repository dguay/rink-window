import { GAMES, TOURNAMENT_META, type TeamSlot, type TournamentGame } from '../data/schedule';
import {
  DEFAULT_STATIC_DTSTAMP_ISO,
  generateMultiGameIcsContent,
  parseIcsEvents,
} from './ics-core';
import { SITE_ORIGIN } from './site';

/** Canonical production origin for feed URLs, derived from the shared `SITE_ORIGIN`. */
export const CANONICAL_SITE_ORIGIN = SITE_ORIGIN;
export const FEED_REFRESH_INTERVAL = 'PT12H';

export interface StaticFeedDefinition {
  id: string; // 'all' or lowercase nation code e.g. 'can'
  nationCode: string | null; // null for full tournament, uppercase code e.g. 'CAN' for nations
  label: string;
  calendarName: string;
  calendarDescription: string;
  fileName: string; // relative path in dist/, e.g. 'feeds/all.ics'
  path: string; // public URL path, e.g. '/feeds/all.ics'
  games: readonly TournamentGame[];
}

export interface GeneratedStaticFeed extends StaticFeedDefinition {
  content: string;
}

export function getParticipatingNations(): readonly TeamSlot[] {
  const byCode = new Map<string, TeamSlot>();
  for (const game of GAMES) {
    for (const team of [game.away, game.home]) {
      if (!team.isTbd && !byCode.has(team.code)) {
        byCode.set(team.code, team);
      }
    }
  }
  return Array.from(byCode.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function getStaticFeedDefinitions(): readonly StaticFeedDefinition[] {
  const allFeed: StaticFeedDefinition = {
    id: 'all',
    nationCode: null,
    label: `All ${GAMES.length} games (Full tournament)`,
    calendarName: `${TOURNAMENT_META.shortName} (All ${GAMES.length} Games)`,
    calendarDescription: `Official spoiler-free schedule for all ${GAMES.length} games of the ${TOURNAMENT_META.name} in ${TOURNAMENT_META.hostCities}.`,
    fileName: 'feeds/all.ics',
    path: '/feeds/all.ics',
    games: GAMES,
  };

  const nationFeeds: StaticFeedDefinition[] = getParticipatingNations().map((team) => {
    const slug = team.code.toLowerCase();
    const games = GAMES.filter(
      (game) => game.away.code === team.code || game.home.code === team.code
    );
    return {
      id: slug,
      nationCode: team.code,
      label: `${team.name} (${games.length} ${games.length === 1 ? 'game' : 'games'})`,
      calendarName: `${TOURNAMENT_META.shortName}: ${team.name}`,
      calendarDescription: `Official spoiler-free schedule for ${team.name} at the ${TOURNAMENT_META.name} in ${TOURNAMENT_META.hostCities}.`,
      fileName: `feeds/${slug}.ics`,
      path: `/feeds/${slug}.ics`,
      games,
    };
  });

  return [allFeed, ...nationFeeds];
}

export function getFeedPathForScope(scope: string): string {
  const normalized = scope.trim().toLowerCase();
  if (!normalized || normalized === 'all') {
    return '/feeds/all.ics';
  }
  return `/feeds/${normalized}.ics`;
}

export function buildFeedHttpsUrl(feedPath: string, runtimeOrigin?: string): string {
  const cleanPath = feedPath.startsWith('/') ? feedPath : `/${feedPath}`;
  let baseOrigin = CANONICAL_SITE_ORIGIN;
  if (runtimeOrigin) {
    try {
      const parsed = new URL(runtimeOrigin);
      if (parsed.protocol === 'https:') {
        baseOrigin = parsed.origin;
      }
    } catch {
      // Fallback to canonical origin
    }
  }
  return `${baseOrigin}${cleanPath}`;
}

export function buildFeedWebcalUrl(httpsUrl: string): string {
  return httpsUrl.replace(/^https?:\/\//i, 'webcal://');
}

export function buildAllStaticFeeds(options?: {
  dtStamp?: Date;
  origin?: string;
}): GeneratedStaticFeed[] {
  const dtStamp = options?.dtStamp ?? new Date(DEFAULT_STATIC_DTSTAMP_ISO);
  const origin = options?.origin ?? CANONICAL_SITE_ORIGIN;

  return getStaticFeedDefinitions().map((def) => {
    const content = generateMultiGameIcsContent(def.games, {
      dtStamp,
      calendarName: def.calendarName,
      calendarDescription: def.calendarDescription,
      refreshInterval: FEED_REFRESH_INTERVAL,
      calendarUrl: buildFeedHttpsUrl(def.path, origin),
    });

    // Fail-fast build-time validation against the strict RFC 5545 parser
    const parsed = parseIcsEvents(content);
    if (parsed.length !== def.games.length) {
      throw new Error(
        `Static feed ${def.fileName} expected ${def.games.length} VEVENTs, parsed ${parsed.length}`
      );
    }

    return {
      ...def,
      content,
    };
  });
}

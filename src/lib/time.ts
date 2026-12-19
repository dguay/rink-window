import { GAMES, type TournamentGame } from '../data/schedule';

export interface LocalGameView {
  game: TournamentGame;
  startMs: number;
  endMs: number;
  localDateKey: string; // YYYY-MM-DD in visitor timezone
  localMinutesFromMidnight: number; // 0..1439
  localTimeLabel: string; // e.g. "7:00 PM"
  localEndTimeLabel: string;
  localDayShort: string; // e.g. "Sat, Dec 26"
  localDayLong: string; // e.g. "Saturday, December 26, 2026"
  tzAbbr: string; // e.g. "EST", "MST", "CET", "UTC"
  crossesFromArenaDate: boolean;
  endsAtMidnight: boolean;
  crossesMidnightDuringGame: boolean;
}

export interface LocalTournamentDay {
  dateKey: string;
  shortLabel: string;
  weekdayShort: string;
  dayNumber: string;
  monthShort: string;
  longLabel: string;
  games: LocalGameView[];
  isRestDay: boolean;
}

export interface SnapResult {
  snapped: boolean;
  dayKey: string;
  windowStartMin: number;
  windowDurationMin: number;
  targetGame: LocalGameView | null;
  crossedDay: boolean;
  reason: string;
}

export function detectVisitorTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && isValidTimeZone(tz)) {
      return tz;
    }
  } catch {
    // Fallback below
  }
  return 'UTC';
}

export type ClockFormat = '12h' | '24h';

export function isDefault24hTimeZone(tz: string): boolean {
  return tz.startsWith('Europe/') || tz.startsWith('Asia/') || tz === 'UTC';
}

export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const GMT_OFFSET_FALLBACK_ABBR: Record<string, string> = {
  'Europe/Stockholm': 'CET',
  'Europe/Prague': 'CET',
  'Europe/Zurich': 'CET',
  'Europe/Berlin': 'CET',
  'Europe/Oslo': 'CET',
  'Europe/Bratislava': 'CET',
  'Europe/Helsinki': 'EET',
  'Europe/Riga': 'EET',
  'Asia/Tokyo': 'JST',
  'Australia/Sydney': 'AEDT',
};

export function getTimeZoneAbbreviation(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(date);
    const shortName = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (shortName && !shortName.startsWith('GMT')) {
      return shortName;
    }
    if (GMT_OFFSET_FALLBACK_ABBR[timeZone]) {
      return GMT_OFFSET_FALLBACK_ABBR[timeZone];
    }
    return shortName ?? timeZone;
  } catch {
    return timeZone;
  }
}

export function formatFriendlyTimeZone(timeZone: string): string {
  const curated = CURATED_TIMEZONES.find((c) => c.id === timeZone);
  if (curated) {
    return curated.label.split(' / ')[0].replace(/\s*\([^)]*\)$/, '');
  }
  const city = timeZone.split('/').pop()?.replace(/_/g, ' ');
  return city || timeZone;
}

function getDatePartsInTz(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const lookup = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = lookup('year');
  const month = lookup('month');
  const day = lookup('day');
  const hour = Number(lookup('hour')) % 24;
  const minute = Number(lookup('minute'));

  return {
    dateKey: `${year}-${month}-${day}`,
    minutesFromMidnight: hour * 60 + minute,
    hour,
    minute,
  };
}

export function formatMinutesAsClock(
  totalMinutes: number,
  clockFormat: ClockFormat = '12h'
): string {
  const rounded = Math.round(totalMinutes);
  if (clockFormat === '24h') {
    if (rounded === 1440) {
      return '24:00';
    }
    const normalized = ((rounded % 1440) + 1440) % 1440;
    const hour24 = Math.floor(normalized / 60);
    const minute = normalized % 60;
    const hourStr = hour24 < 10 ? `0${hour24}` : `${hour24}`;
    const minStr = minute < 10 ? `0${minute}` : `${minute}`;
    return `${hourStr}:${minStr}`;
  }
  const normalized = ((rounded % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 || 12;
  const minStr = minute < 10 ? `0${minute}` : `${minute}`;
  return `${hour12}:${minStr} ${suffix}`;
}

export function formatTimeInTz(
  date: Date,
  timeZone: string,
  clockFormat: ClockFormat = '12h'
): string {
  if (clockFormat === '24h') {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return formatted.startsWith('24:') ? `00:${formatted.slice(3)}` : formatted;
  }
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatWindowRange(
  startMin: number,
  durationMin: number,
  tzAbbr: string,
  clockFormat: ClockFormat = '12h'
): string {
  if (durationMin >= 1440) {
    return `Full day (${tzAbbr})`;
  }
  const endMin = startMin + durationMin;
  if (clockFormat === '24h') {
    const startLabel = formatMinutesAsClock(startMin, '24h');
    const endLabel =
      endMin >= 1440 ? '24:00' : formatMinutesAsClock(endMin, '24h');
    return `${startLabel} to ${endLabel} (${tzAbbr})`;
  }
  const startLabel = formatMinutesAsClock(startMin, '12h');
  const endLabel =
    endMin >= 1440 ? '12:00 AM (+1d)' : formatMinutesAsClock(endMin, '12h');
  return `${startLabel} to ${endLabel} (${tzAbbr})`;
}

export function projectGameToTimeZone(
  game: TournamentGame,
  timeZone: string,
  clockFormat: ClockFormat = '12h'
): LocalGameView {
  const startDate = new Date(game.utcStart);
  const endDate = new Date(startDate.getTime() + game.durationMinutes * 60_000);

  const startParts = getDatePartsInTz(startDate, timeZone);
  const endParts = getDatePartsInTz(endDate, timeZone);

  const localDayShort = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(startDate);

  const localDayLong = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(startDate);

  const endsOnNextDay = startParts.dateKey !== endParts.dateKey;
  const endsAtMidnight =
    endsOnNextDay && endParts.hour === 0 && endParts.minute === 0;
  const crossesMidnightDuringGame =
    endsOnNextDay && (endParts.hour > 0 || endParts.minute > 0);

  return {
    game,
    startMs: startDate.getTime(),
    endMs: endDate.getTime(),
    localDateKey: startParts.dateKey,
    localMinutesFromMidnight: startParts.minutesFromMidnight,
    localTimeLabel: formatTimeInTz(startDate, timeZone, clockFormat),
    localEndTimeLabel: formatTimeInTz(endDate, timeZone, clockFormat),
    localDayShort,
    localDayLong,
    tzAbbr: getTimeZoneAbbreviation(startDate, timeZone),
    crossesFromArenaDate: startParts.dateKey !== game.arenaDate,
    endsAtMidnight,
    crossesMidnightDuringGame,
  };
}

function addDaysToDateKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatDateKeyLabels(dateKey: string) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const noonUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return {
    shortLabel: new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(noonUtc),
    weekdayShort: new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
    }).format(noonUtc),
    monthShort: new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      month: 'short',
    }).format(noonUtc),
    dayNumber: String(d),
    longLabel: new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(noonUtc),
  };
}

export function buildLocalTournamentDays(
  timeZone: string,
  clockFormat: ClockFormat = '12h'
): {
  days: LocalTournamentDay[];
  allGames: LocalGameView[];
} {
  const allGames = GAMES.map((g) =>
    projectGameToTimeZone(g, timeZone, clockFormat)
  ).sort((a, b) => a.startMs - b.startMs);

  const byDate = new Map<string, LocalGameView[]>();
  for (const gv of allGames) {
    const existing = byDate.get(gv.localDateKey);
    if (existing) {
      existing.push(gv);
    } else {
      byDate.set(gv.localDateKey, [gv]);
    }
  }

  const firstKey = allGames[0].localDateKey;
  const lastKey = allGames[allGames.length - 1].localDateKey;
  const days: LocalTournamentDay[] = [];

  let cursor = firstKey;
  let guard = 0;
  while (cursor <= lastKey && guard < 20) {
    const games = byDate.get(cursor) ?? [];
    const labels = formatDateKeyLabels(cursor);
    days.push({
      dateKey: cursor,
      ...labels,
      games,
      isRestDay: games.length === 0,
    });
    cursor = addDaysToDateKey(cursor, 1);
    guard += 1;
  }

  return { days, allGames };
}

export const DEFAULT_GAME_DURATION_MIN = 150;

/**
 * Checks whether a game fits inside the selected free-time window [startMin, startMin + durationMin].
 * A game fits when its scheduled puck drop starts on or after windowStartMin AND its estimated
 * end (puck drop + durationMinutes) finishes on or before windowEnd.
 * When the visitor's window runs through the end of the local day (windowEnd >= 1440), late-night
 * games that start within the window and finish past midnight also fit.
 */
export function getGamesInWindow(
  dayGames: readonly LocalGameView[],
  windowStartMin: number,
  windowDurationMin: number
): LocalGameView[] {
  const windowEnd = windowStartMin + windowDurationMin;
  return dayGames.filter((gv) => {
    const startMin = gv.localMinutesFromMidnight;
    const endMin = startMin + gv.game.durationMinutes;
    if (startMin < windowStartMin) return false;
    if (windowEnd >= 1440) {
      return startMin < 1440;
    }
    return endMin <= windowEnd;
  });
}

/**
 * Computes a clamped start minute on a 0..1440 day track so the target game
 * (puck drop through estimated end) fits completely inside the window.
 */
export function centerWindowOnGame(
  puckDropMin: number,
  durationMin: number,
  gameDurationMin: number = DEFAULT_GAME_DURATION_MIN
): number {
  const effectiveDuration = Math.max(gameDurationMin, durationMin);
  if (effectiveDuration >= 1440) return 0;

  // For late-night games crossing midnight during play, anchor flush to midnight (end === 1440)
  // while keeping puckDropMin >= start.
  if (puckDropMin + gameDurationMin > 1440) {
    return Math.max(0, Math.min(puckDropMin, 1440 - effectiveDuration));
  }

  const slack = effectiveDuration - gameDurationMin;
  const maxLeadIn = Math.min(45, Math.floor(slack / 2 / 15) * 15);
  const rawStart = puckDropMin - maxLeadIn;
  const snapped = Math.round(rawStart / 15) * 15;
  const minValidStart = Math.max(0, puckDropMin + gameDurationMin - effectiveDuration);
  const maxValidStart = Math.min(puckDropMin, 1440 - effectiveDuration);
  return Math.max(minValidStart, Math.min(maxValidStart, snapped));
}

export type SnapDirection = 'forward' | 'backward';

/**
 * Magnetic snap: when a free-time window on `activeDayKey` fits zero complete games,
 * snap forward (default) to the next scheduled game that fits, or backward (for leftward
 * keyboard steps) to the previous scheduled game, skipping rest days cleanly in either direction.
 */
export function resolveMagneticSnap(
  days: readonly LocalTournamentDay[],
  activeDayKey: string,
  windowStartMin: number,
  windowDurationMin: number,
  direction: SnapDirection = 'forward'
): SnapResult {
  const effectiveDuration = Math.max(DEFAULT_GAME_DURATION_MIN, windowDurationMin);
  const clampedStart = Math.max(0, Math.min(1440 - effectiveDuration, windowStartMin));
  const activeDay = days.find((d) => d.dateKey === activeDayKey) ?? days[0];
  const currentMatches = getGamesInWindow(
    activeDay.games,
    clampedStart,
    effectiveDuration
  );

  if (currentMatches.length > 0) {
    return {
      snapped: false,
      dayKey: activeDay.dateKey,
      windowStartMin: clampedStart,
      windowDurationMin: effectiveDuration,
      targetGame: currentMatches[0],
      crossedDay: false,
      reason: '',
    };
  }

  const dayIdx = days.findIndex((d) => d.dateKey === activeDay.dateKey);

  if (direction === 'backward') {
    // 1. Latest game on the same local day starting strictly before the window's start
    const earlierSameDay = [...activeDay.games]
      .reverse()
      .find((gv) => gv.localMinutesFromMidnight < clampedStart);
    if (earlierSameDay) {
      const newStart = centerWindowOnGame(
        earlierSameDay.localMinutesFromMidnight,
        effectiveDuration,
        earlierSameDay.game.durationMinutes
      );
      return {
        snapped: true,
        dayKey: activeDay.dateKey,
        windowStartMin: newStart,
        windowDurationMin: effectiveDuration,
        targetGame: earlierSameDay,
        crossedDay: false,
        reason: `Snapped to previous puck drop: ${earlierSameDay.localTimeLabel} (${earlierSameDay.game.away.code} vs ${earlierSameDay.game.home.code})`,
      };
    }

    // 2. Latest game on a previous local day (skipping rest days)
    for (let i = dayIdx - 1; i >= 0; i -= 1) {
      if (days[i].games.length > 0) {
        const prevGame = days[i].games[days[i].games.length - 1];
        const newStart = centerWindowOnGame(
          prevGame.localMinutesFromMidnight,
          effectiveDuration,
          prevGame.game.durationMinutes
        );
        return {
          snapped: true,
          dayKey: days[i].dateKey,
          windowStartMin: newStart,
          windowDurationMin: effectiveDuration,
          targetGame: prevGame,
          crossedDay: true,
          reason: `No earlier game fits on ${activeDay.shortLabel}. Jumped back to ${days[i].shortLabel} at ${prevGame.localTimeLabel}`,
        };
      }
    }

    // 3. Before the very first game of the tournament: anchor on the first scheduled game
    const firstGame =
      activeDay.games[0] ??
      days.find((d) => d.games.length > 0)?.games[0] ??
      null;
    if (firstGame) {
      const newStart = centerWindowOnGame(
        firstGame.localMinutesFromMidnight,
        effectiveDuration,
        firstGame.game.durationMinutes
      );
      return {
        snapped: true,
        dayKey: firstGame.localDateKey,
        windowStartMin: newStart,
        windowDurationMin: effectiveDuration,
        targetGame: firstGame,
        crossedDay: firstGame.localDateKey !== activeDay.dateKey,
        reason: `Snapped to opening puck drop: ${firstGame.localDayShort} at ${firstGame.localTimeLabel}`,
      };
    }
  }

  // Forward direction (default):
  // 1. Next game on the same local day starting at or after the window's start
  const laterSameDay = activeDay.games.find(
    (gv) => gv.localMinutesFromMidnight >= clampedStart
  );
  if (laterSameDay) {
    const newStart = centerWindowOnGame(
      laterSameDay.localMinutesFromMidnight,
      effectiveDuration,
      laterSameDay.game.durationMinutes
    );
    return {
      snapped: true,
      dayKey: activeDay.dateKey,
      windowStartMin: newStart,
      windowDurationMin: effectiveDuration,
      targetGame: laterSameDay,
      crossedDay: false,
      reason: `Snapped to next puck drop: ${laterSameDay.localTimeLabel} (${laterSameDay.game.away.code} vs ${laterSameDay.game.home.code})`,
    };
  }

  // 2. Next game on an upcoming local day (skipping rest days)
  for (let i = dayIdx + 1; i < days.length; i += 1) {
    if (days[i].games.length > 0) {
      const nextGame = days[i].games[0];
      const newStart = centerWindowOnGame(
        nextGame.localMinutesFromMidnight,
        effectiveDuration,
        nextGame.game.durationMinutes
      );
      return {
        snapped: true,
        dayKey: days[i].dateKey,
        windowStartMin: newStart,
        windowDurationMin: effectiveDuration,
        targetGame: nextGame,
        crossedDay: true,
        reason: `No later game fits on ${activeDay.shortLabel}. Jumped to ${days[i].shortLabel} at ${nextGame.localTimeLabel}`,
      };
    }
  }

  // 3. Past the final game of the tournament: snap back to the final scheduled game
  const fallbackGame =
    activeDay.games[activeDay.games.length - 1] ??
    [...days].reverse().find((d) => d.games.length > 0)?.games.slice(-1)[0] ??
    null;

  if (fallbackGame) {
    const newStart = centerWindowOnGame(
      fallbackGame.localMinutesFromMidnight,
      effectiveDuration,
      fallbackGame.game.durationMinutes
    );
    return {
      snapped: true,
      dayKey: fallbackGame.localDateKey,
      windowStartMin: newStart,
      windowDurationMin: effectiveDuration,
      targetGame: fallbackGame,
      crossedDay: fallbackGame.localDateKey !== activeDay.dateKey,
      reason: `Snapped to final puck drop: ${fallbackGame.localDayShort} at ${fallbackGame.localTimeLabel}`,
    };
  }

  return {
    snapped: false,
    dayKey: activeDay.dateKey,
    windowStartMin: clampedStart,
    windowDurationMin: effectiveDuration,
    targetGame: null,
    crossedDay: false,
    reason: '',
  };
}

export function getMatchupHeadline(game: TournamentGame): string {
  return `${game.away.name} vs ${game.home.name}`;
}

export function getMatchupShort(game: TournamentGame): string {
  return `${game.away.code} vs ${game.home.code}`;
}

export function getIcePuckLabel(game: TournamentGame): string {
  if (game.round === 'Relegation') return 'REL';
  if (game.round === 'Quarterfinal') return game.away.code;
  if (game.round === 'Semifinal') return game.away.code;
  if (game.round === 'Bronze Medal') return 'BRONZE';
  if (game.round === 'Gold Medal') return 'GOLD';
  return `${game.away.code} vs ${game.home.code}`;
}

function formatArenaWallClock(arenaTimeLabel: string, clockFormat: ClockFormat): string {
  const cleaned = arenaTimeLabel.replace(/\s*MDT$/i, '').trim();
  if (clockFormat !== '24h') {
    return cleaned;
  }
  const match = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) {
    return cleaned;
  }
  let hour = Number(match[1]) % 12;
  if (match[3].toUpperCase() === 'PM') {
    hour += 12;
  }
  return `${String(hour).padStart(2, '0')}:${match[2]}`;
}

export function formatArenaReference(
  game: TournamentGame,
  clockFormat: ClockFormat = '12h'
): string {
  const [y, m, d] = game.arenaDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const datePart = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  }).format(dt);
  const timePart = formatArenaWallClock(game.arenaTimeLabel, clockFormat);
  return `${datePart}, ${timePart} in ${game.venue.city}`;
}

export type TimeZoneGroup = 'North America' | 'Europe' | 'Global';

export interface CuratedTimeZone {
  id: string;
  label: string;
  group: TimeZoneGroup;
}

export const CURATED_TIMEZONES: readonly CuratedTimeZone[] = [
  { id: 'America/Edmonton', label: 'Edmonton / Host Arenas', group: 'North America' },
  { id: 'America/Vancouver', label: 'Vancouver / Los Angeles', group: 'North America' },
  { id: 'America/Winnipeg', label: 'Winnipeg / Chicago', group: 'North America' },
  { id: 'America/Toronto', label: 'Toronto / New York', group: 'North America' },
  { id: 'America/Halifax', label: 'Halifax / Atlantic', group: 'North America' },
  { id: 'Europe/London', label: 'London', group: 'Europe' },
  { id: 'Europe/Stockholm', label: 'Stockholm / Central Europe', group: 'Europe' },
  { id: 'Europe/Prague', label: 'Prague / Berlin / Zurich', group: 'Europe' },
  { id: 'Europe/Helsinki', label: 'Helsinki / Riga', group: 'Europe' },
  { id: 'Asia/Tokyo', label: 'Tokyo', group: 'Global' },
  { id: 'Australia/Sydney', label: 'Sydney', group: 'Global' },
  { id: 'UTC', label: 'UTC', group: 'Global' },
] as const;

export const TIMEZONE_GROUPS: readonly {
  label: TimeZoneGroup;
  options: readonly CuratedTimeZone[];
}[] = (['North America', 'Europe', 'Global'] as const).map((group) => ({
  label: group,
  options: CURATED_TIMEZONES.filter((tz) => tz.group === group),
}));

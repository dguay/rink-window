import { GAMES, TOURNAMENT_META, type TournamentGame } from '../../data/schedule';

/** One of the 11 tournament days, in arena (America/Edmonton) dates. */
export interface PlayDay {
  /** Arena date, e.g. `2026-12-26`. The seed of everything deterministic about the day. */
  dateKey: string;
  /** 1 to 11. */
  number: number;
  /** `Sat` */
  weekday: string;
  /** `Dec 26` */
  shortLabel: string;
  /** `Sat, Dec 26` */
  label: string;
  /** In puck-drop order; empty on the two rest days. */
  games: readonly TournamentGame[];
  isRest: boolean;
}

const DAY_MS = 86_400_000;

function buildPlayDays(): PlayDay[] {
  const dates = GAMES.map((g) => g.arenaDate).sort();
  const first = Date.parse(`${dates[0]}T12:00:00Z`);
  const last = Date.parse(`${dates[dates.length - 1]}T12:00:00Z`);
  const format = (options: Intl.DateTimeFormatOptions, at: Date) =>
    new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(at);
  const days: PlayDay[] = [];
  for (let at = first; at <= last; at += DAY_MS) {
    const date = new Date(at);
    const dateKey = date.toISOString().slice(0, 10);
    const games = GAMES.filter((g) => g.arenaDate === dateKey).sort((a, b) =>
      a.utcStart.localeCompare(b.utcStart)
    );
    const weekday = format({ weekday: 'short' }, date);
    const shortLabel = format({ month: 'short', day: 'numeric' }, date);
    days.push({
      dateKey,
      number: days.length + 1,
      weekday,
      shortLabel,
      label: `${weekday}, ${shortLabel}`,
      games,
      isRest: games.length === 0,
    });
  }
  return days;
}

export const PLAY_DAYS: readonly PlayDay[] = buildPlayDays();

export function findPlayDay(dateKey: string | null | undefined): PlayDay | null {
  return PLAY_DAYS.find((day) => day.dateKey === dateKey) ?? null;
}

/** Calendar date (`YYYY-MM-DD`) of an instant in a time zone. */
export function dateKeyIn(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Today's day at the arenas, so every friend gets the same challenge; clamped to the tournament. */
export function currentPlayDay(now: Date): PlayDay {
  const today = dateKeyIn(TOURNAMENT_META.arenaTimeZone, now);
  const last = PLAY_DAYS[PLAY_DAYS.length - 1];
  if (today > last.dateKey) return last;
  return findPlayDay(today) ?? PLAY_DAYS[0];
}

/**
 * A result keeps a streak alive only when played on its day, by the arena's date or the visitor's
 * (a fan in Stockholm playing over breakfast is not early).
 */
export function isLiveDay(dateKey: string, now: Date, visitorTimeZone: string): boolean {
  return (
    dateKeyIn(TOURNAMENT_META.arenaTimeZone, now) === dateKey ||
    dateKeyIn(visitorTimeZone, now) === dateKey
  );
}

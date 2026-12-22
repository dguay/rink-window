import type { LocalTournamentDay } from './time';

const DAY_MINUTES = 1440;
/** Share of the sheet a folded (compressed) stretch keeps, so the window can still reach it. */
const FOLD_PERCENT = 10;
/** Folding less than this buys no room worth the broken scale. */
const MIN_FOLD_MINUTES = 6 * 60;
/** Always leaves at least 8 linear hours, so a late single game keeps a readable trail. */
const MAX_FOLD_MINUTES = 16 * 60;

/**
 * Minute <-> position mapping of one local day on the rink sheet. Everything drawn on or read from
 * the sheet goes through it: pucks, trails, window, Now marker, axis ticks and pointer input.
 */
export interface TimelineScale {
  /** Hours from midnight to this minute share the first 10% of the sheet. 0 means a linear day. */
  readonly foldEndMin: number;
  toPercent(minute: number): number;
  toMinutes(percent: number): number;
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

export function createTimelineScale(foldEndMin: number): TimelineScale {
  const foldPercent = foldEndMin > 0 ? FOLD_PERCENT : 0;
  const openMinutes = DAY_MINUTES - foldEndMin;
  const openPercent = 100 - foldPercent;

  return {
    foldEndMin,
    toPercent(minute) {
      const m = clamp(minute, DAY_MINUTES);
      return m < foldEndMin
        ? (m / foldEndMin) * foldPercent
        : foldPercent + ((m - foldEndMin) / openMinutes) * openPercent;
    },
    toMinutes(percent) {
      const p = clamp(percent, 100);
      return p < foldPercent
        ? (p / foldPercent) * foldEndMin
        : foldEndMin + ((p - foldPercent) / openPercent) * openMinutes;
    },
  };
}

/**
 * Folds the empty hours before the day's first puck drop, up to an even hour at least one hour
 * ahead of it. Days with an early game (or none) stay linear.
 */
export function getDayTimelineScale(day: Pick<LocalTournamentDay, 'games'>): TimelineScale {
  if (day.games.length === 0) return createTimelineScale(0);
  const firstDrop = Math.min(...day.games.map((gv) => gv.localMinutesFromMidnight));
  const foldEnd = Math.min(MAX_FOLD_MINUTES, Math.floor((firstDrop - 60) / 120) * 120);
  return createTimelineScale(foldEnd >= MIN_FOLD_MINUTES ? foldEnd : 0);
}

/** Whole hours to label, at least `minGapPercent` of the sheet apart. Always includes both midnights. */
export function getAxisHours(scale: TimelineScale, minGapPercent: number): number[] {
  const foldEndHour = scale.foldEndMin / 60;
  const hourPercent = scale.toPercent(DAY_MINUTES) - scale.toPercent(DAY_MINUTES - 60);
  const step = [1, 2, 3, 4, 6].find((h) => h * hourPercent >= minGapPercent) ?? 12;

  const hours = [0];
  for (let hour = foldEndHour; hour < 24; hour += 1) {
    if (hour === 0 || (hour !== foldEndHour && hour % step !== 0)) continue;
    const percent = scale.toPercent(hour * 60);
    const previous = scale.toPercent(hours[hours.length - 1] * 60);
    if (percent - previous >= minGapPercent && 100 - percent >= minGapPercent) hours.push(hour);
  }
  return [...hours, 24];
}

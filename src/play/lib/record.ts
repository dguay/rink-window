import { currentPlayDay, PLAY_DAYS } from './days';

/** Results stay in this browser. A blocked or corrupt store plays as an empty one. */
export interface DayRecord {
  /** Best score for the day; higher is better. */
  best: number;
  /** Played on its day, so it counts toward the streak. */
  live: boolean;
  /** Game-specific text for the best run (e.g. a packed run to rebuild its result card). */
  detail?: string;
}

export interface PlayRecord {
  days: Record<string, DayRecord>;
  /** Remembered so a duel link carries the sender's name without retyping it. */
  name: string;
}

export const RECORD_STORAGE_KEY = 'rink-window-play';
const EMPTY: PlayRecord = { days: {}, name: '' };

export function parseRecord(raw: string | null): PlayRecord {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<PlayRecord> | null;
    if (!value || typeof value !== 'object') return EMPTY;
    const days: Record<string, DayRecord> = {};
    for (const { dateKey } of PLAY_DAYS) {
      const entry = value.days?.[dateKey];
      if (!entry || !Number.isFinite(entry.best)) continue;
      days[dateKey] = {
        best: entry.best,
        live: entry.live === true,
        ...(typeof entry.detail === 'string' ? { detail: entry.detail } : {}),
      };
    }
    return { days, name: typeof value.name === 'string' ? value.name : '' };
  } catch {
    return EMPTY;
  }
}

export function loadRecord(): PlayRecord {
  try {
    return parseRecord(window.localStorage.getItem(RECORD_STORAGE_KEY));
  } catch {
    return EMPTY;
  }
}

export function saveRecord(record: PlayRecord): void {
  try {
    window.localStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Private mode or a full store: the session still plays, it just is not remembered.
  }
}

/** Adds a finished run: the best score wins, and a live day never turns back into a practice one. */
export function withResult(
  record: PlayRecord,
  dateKey: string,
  run: { score: number; live: boolean; detail?: string }
): PlayRecord {
  const previous = record.days[dateKey];
  const isBest = !previous || run.score > previous.best;
  const next: DayRecord = {
    ...(isBest
      ? { best: run.score, ...(run.detail === undefined ? {} : { detail: run.detail }) }
      : previous),
    live: run.live || previous?.live === true,
  };
  return { ...record, days: { ...record.days, [dateKey]: next } };
}

/**
 * Consecutive tournament days played on their day, rest days included, ending today. A day still
 * in progress does not break the streak; it just has not added to it yet.
 */
export function currentStreak(record: PlayRecord, now: Date): number {
  const played = (index: number) => record.days[PLAY_DAYS[index]?.dateKey]?.live === true;
  let index = PLAY_DAYS.indexOf(currentPlayDay(now));
  if (!played(index)) index -= 1;
  let streak = 0;
  while (index >= 0 && played(index)) {
    streak += 1;
    index -= 1;
  }
  return streak;
}

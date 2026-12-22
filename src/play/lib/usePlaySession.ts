import { useCallback, useEffect, useMemo, useState } from 'react';
import { currentPlayDay, findPlayDay, isLiveDay, type PlayDay } from './days';
import { buildDuelUrl, cleanDuelName, decodeDuel, DUEL_PARAM, type Duel } from './duel';
import { currentStreak, loadRecord, saveRecord, withResult, type PlayRecord } from './record';

export type PlayTheme = 'light' | 'dark';

export interface PlaySession {
  day: PlayDay;
  /** Switches day, drops any duel and updates the address bar. */
  selectDay: (dateKey: string) => void;
  /** The friend's run from the link, only while its own day is open. */
  duel: Duel | null;
  record: PlayRecord;
  streak: number;
  /** Stores a finished run for the open day; `score` is higher-is-better. */
  finish: (run: { score: number; detail?: string }) => void;
  name: string;
  setName: (name: string) => void;
  /** Link that challenges a friend with this payload on the open day. */
  duelUrl: (payload: Uint8Array) => string;
  theme: PlayTheme;
  toggleTheme: () => void;
}

const visitorTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function readAddress(version: number): { day: PlayDay; duel: Duel | null } {
  const params = new URLSearchParams(window.location.search);
  const duel = decodeDuel(params.get(DUEL_PARAM), version);
  const day =
    (duel && findPlayDay(duel.dateKey)) ??
    findPlayDay(params.get('day')) ??
    currentPlayDay(new Date());
  return { day, duel };
}

/** Everything around a run: day, friend duel, local record and theme. `version` guards old links. */
export function usePlaySession(version: number): PlaySession {
  const [{ day, duel }, setAddress] = useState(() => readAddress(version));
  const [record, setRecord] = useState(loadRecord);
  const [theme, setTheme] = useState<PlayTheme>(() =>
    document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  );

  useEffect(() => {
    const onPopState = () => setAddress(readAddress(version));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [version]);

  const update = useCallback((change: (previous: PlayRecord) => PlayRecord) => {
    // Read again first: another tab may have finished a day since this one loaded.
    const next = change(loadRecord());
    saveRecord(next);
    setRecord(next);
  }, []);

  const selectDay = useCallback((dateKey: string) => {
    const next = findPlayDay(dateKey);
    if (!next) return;
    window.history.pushState(null, '', `/play?day=${next.dateKey}`);
    setAddress({ day: next, duel: null });
  }, []);

  const finish = useCallback(
    (run: { score: number; detail?: string }) => {
      const live = isLiveDay(day.dateKey, new Date(), visitorTimeZone());
      update((previous) => withResult(previous, day.dateKey, { ...run, live }));
    },
    [day, update]
  );

  const setName = useCallback(
    (name: string) => update((previous) => ({ ...previous, name: [...name].slice(0, 16).join('') })),
    [update]
  );

  const name = record.name;
  const duelUrl = useCallback(
    (payload: Uint8Array) =>
      buildDuelUrl(window.location.origin, {
        version,
        dateKey: day.dateKey,
        name: cleanDuelName(name),
        payload,
      }),
    [day, name, version]
  );

  const toggleTheme = useCallback(() => {
    setTheme((previous) => {
      const next = previous === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', next === 'light' ? '#f4f7fb' : '#0c0c0d');
      try {
        window.localStorage.setItem('rink-window-theme', next);
      } catch {
        // Private mode: the choice lasts for this visit.
      }
      return next;
    });
  }, []);

  return useMemo(
    () => ({
      day, selectDay, duel, record, streak: currentStreak(record, new Date()),
      finish, name, setName, duelUrl, theme, toggleTheme,
    }),
    [day, selectDay, duel, record, finish, name, setName, duelUrl, theme, toggleTheme]
  );
}

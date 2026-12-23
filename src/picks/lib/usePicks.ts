import { useCallback, useEffect, useRef, useState } from 'react';
import { NAME_PARAM, PICKS_PARAM } from '../../lib/landingRoutes';
import { NO_PICKS, undo, type Picks } from './bracket';
import {
  cleanName,
  decodePicks,
  MAX_NAME_LENGTH,
  parseSaved,
  PICKS_STORAGE_KEY,
  serializeSaved,
  type SavedPicks,
} from './code';

export interface FriendPicks {
  picks: Picks;
  name: string;
}

function load(): SavedPicks {
  try {
    return parseSaved(window.localStorage.getItem(PICKS_STORAGE_KEY));
  } catch {
    return parseSaved(null);
  }
}

function readFriend(own: SavedPicks): FriendPicks | null {
  const params = new URLSearchParams(window.location.search);
  const picks = decodePicks(params.get(PICKS_PARAM));
  if (!picks) return null;
  const name = cleanName(params.get(NAME_PARAM) ?? '');
  // Your own link, opened from the chat you sent it to: show your picks, not a comparison with you.
  const isOwn = name === cleanName(own.name) && serializeSaved({ picks, name: '' }) === serializeSaved({ picks: own.picks, name: '' });
  return isOwn ? null : { picks, name: name || 'Your friend' };
}

/** The visitor's own picks, kept in this browser, and a friend's from the link. */
export function usePicks() {
  const [saved, setSaved] = useState(load);
  const [friend] = useState(() => readFriend(saved));
  /** Picks just reset, kept until the next pick so one tap brings them back. */
  const [cleared, setCleared] = useState<Picks | null>(null);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    try {
      window.localStorage.setItem(PICKS_STORAGE_KEY, serializeSaved(saved));
    } catch {
      // Private mode or a full store: the picks last for this visit.
    }
  }, [saved]);

  const setPicks = useCallback(
    (change: (previous: Picks) => Picks) => {
      setCleared(null);
      setSaved((previous) => ({ ...previous, picks: change(previous.picks) }));
    },
    []
  );
  const setName = useCallback(
    (name: string) =>
      setSaved((previous) => ({ ...previous, name: [...name].slice(0, MAX_NAME_LENGTH).join('') })),
    []
  );
  const { picks } = saved;
  const reset = useCallback(() => {
    setPicks(() => NO_PICKS);
    setCleared(picks);
  }, [picks, setPicks]);
  const undoLast = useCallback(() => setPicks((previous) => cleared ?? undo(previous)), [cleared, setPicks]);

  return { picks, name: saved.name, friend, wasReset: cleared !== null, setPicks, setName, reset, undoLast };
}

export type PicksTheme = 'light' | 'dark';

export function useTheme(): [PicksTheme, () => void] {
  const [theme, setTheme] = useState<PicksTheme>(() =>
    document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  );
  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', next === 'light' ? '#f4f7fb' : '#0c0c0d');
    try {
      window.localStorage.setItem('rink-window-theme', next);
    } catch {
      // Private mode: the choice lasts for this visit.
    }
    setTheme(next);
  }, [theme]);
  return [theme, toggle];
}

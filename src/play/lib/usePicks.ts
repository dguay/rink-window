import { useCallback, useEffect, useRef, useState } from 'react';
import { NO_PICKS, type Picks } from './bracket';
import {
  cleanName,
  decodePicks,
  MAX_NAME_LENGTH,
  NAME_PARAM,
  parseSaved,
  PICKS_PARAM,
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
    (change: (previous: Picks) => Picks) =>
      setSaved((previous) => ({ ...previous, picks: change(previous.picks) })),
    []
  );
  const setName = useCallback(
    (name: string) =>
      setSaved((previous) => ({ ...previous, name: [...name].slice(0, MAX_NAME_LENGTH).join('') })),
    []
  );
  const startOver = useCallback(() => setPicks(() => NO_PICKS), [setPicks]);

  return { picks: saved.picks, name: saved.name, friend, setPicks, setName, startOver };
}

export type PlayTheme = 'light' | 'dark';

export function useTheme(): [PlayTheme, () => void] {
  const [theme, setTheme] = useState<PlayTheme>(() =>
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

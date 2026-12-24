import { useCallback, useEffect, useRef, useState } from 'react';
import { NAME_PARAM, PICKS_LANDING_PATH, PICKS_PARAM } from '../../lib/landingRoutes';
import { currentStep, NO_PICKS, undo, type Picks } from './bracket';
import {
  buildPicksUrl,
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
  /** The query of the link they sent. */
  search: string;
}

/** Set while the address holds the visitor's own picks: the friend's query it replaced, or ''. */
interface OwnAddressState {
  friendSearch: string;
}

function ownAddressState(): OwnAddressState | null {
  const state = window.history.state as Partial<OwnAddressState> | null;
  return typeof state?.friendSearch === 'string' ? { friendSearch: state.friendSearch } : null;
}

function load(): SavedPicks {
  try {
    return parseSaved(window.localStorage.getItem(PICKS_STORAGE_KEY));
  } catch {
    return parseSaved(null);
  }
}

function readFriend(own: SavedPicks): FriendPicks | null {
  const search = ownAddressState()?.friendSearch ?? window.location.search;
  const params = new URLSearchParams(search);
  const picks = decodePicks(params.get(PICKS_PARAM));
  if (!picks) return null;
  const name = cleanName(params.get(NAME_PARAM) ?? '');
  // Your own link, opened from the chat you sent it to: show your picks, not a comparison with you.
  const isOwn = name === cleanName(own.name) && serializeSaved({ picks, name: '' }) === serializeSaved({ picks: own.picks, name: '' });
  return isOwn ? null : { picks, name: name || 'Your friend', search };
}

/**
 * Puts finished picks in the address and the canonical link. People share a page by copying its
 * address or from the browser's menu (Chrome on Android sends the canonical link); a plain `/picks`
 * opens as the receiver's own picks. Unfinished picks give both back as they were.
 */
function useShareableAddress(picks: Picks, name: string, friendSearch: string) {
  useEffect(() => {
    const isDone = currentStep(picks).kind === 'done';
    if (!isDone && !ownAddressState()) return;
    try {
      if (isDone) window.history.replaceState({ friendSearch }, '', buildPicksUrl('', picks, name));
      else window.history.replaceState(null, '', PICKS_LANDING_PATH + friendSearch);
    } catch {
      // Safari limits how often the address may change; the share buttons still work.
    }
    if (!isDone) return;
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) return;
    const original = canonical.href;
    canonical.href = buildPicksUrl(window.location.origin, picks, name);
    return () => {
      canonical.href = original;
    };
  }, [picks, name, friendSearch]);
}

/** The visitor's own picks, kept in this browser, and a friend's from the link. */
export function usePicks() {
  const [saved, setSaved] = useState(load);
  const [friend] = useState(() => readFriend(saved));
  /** Picks just reset, kept until the next pick so one tap brings them back. */
  const [cleared, setCleared] = useState<Picks | null>(null);
  const isFirstRender = useRef(true);
  useShareableAddress(saved.picks, saved.name, friend?.search ?? '');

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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  Globe,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { GAMES, TOURNAMENT_META } from './data/schedule';
import { downloadMultiGameIcs } from './lib/ics';
import {
  buildLocalTournamentDays,
  centerWindowOnGame,
  CURATED_TIMEZONES,
  detectVisitorTimeZone,
  formatFriendlyTimeZone,
  getGamesInWindow,
  getTimeZoneAbbreviation,
  isValidTimeZone,
  resolveMagneticSnap,
  TIMEZONE_GROUPS,
  type LocalGameView,
  type SnapDirection,
} from './lib/time';
import { DayStrip } from './components/DayStrip';
import { RinkTimeline, type SnapGhostState } from './components/RinkTimeline';
import { GameCard } from './components/GameCard';

type ThemeMode = 'dark' | 'light';
type ToastTone = 'success' | 'warning';

interface ToastState {
  message: string;
  tone: ToastTone;
}

interface SnapUndoState {
  dayKey: string;
  startMin: number;
  durationMin: number;
}

const FULL_DAY_MINUTES = 1440;
const DEFAULT_WINDOW_MINUTES = 240;
const TZ_STORAGE_KEY = 'rink-window-tz';
const TOAST_DWELL_MS = 4500;

const PARTICIPATING_NATIONS = Array.from(
  GAMES.reduce((map, game) => {
    for (const team of [game.away, game.home]) {
      if (!team.isTbd && !map.has(team.code)) {
        map.set(team.code, team);
      }
    }
    return map;
  }, new Map<string, (typeof GAMES)[number]['away']>()).values()
).sort((a, b) => a.name.localeCompare(b.name));

const PARTICIPATING_NATION_CODES = new Set(PARTICIPATING_NATIONS.map((n) => n.code));

function getStoredTimeZone(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(TZ_STORAGE_KEY);
    return saved && isValidTimeZone(saved) ? saved : null;
  } catch {
    return null;
  }
}

function readInitialParams() {
  if (typeof window === 'undefined') {
    return {
      tz: null as string | null,
      invalidTz: false,
      day: null as string | null,
      rawDay: null as string | null,
      theme: null as ThemeMode | null,
      start: null as number | null,
      duration: null as number | null,
      team: '',
    };
  }
  const params = new URLSearchParams(window.location.search);
  const tzParam = params.get('tz');
  const dayParam = params.get('day');
  const themeParam = params.get('theme');
  const startParam = params.get('start');
  const durParam = params.get('duration');
  const teamParam = params.get('team')?.trim().toUpperCase() ?? '';
  const theme: ThemeMode | null =
    themeParam === 'light' || themeParam === 'dark' ? themeParam : null;

  const parsedStart =
    startParam !== null && startParam.trim() !== '' && !Number.isNaN(Number(startParam))
      ? Number(startParam)
      : null;
  const parsedDuration =
    durParam !== null && durParam.trim() !== '' && !Number.isNaN(Number(durParam))
      ? Number(durParam)
      : null;

  return {
    tz: tzParam && isValidTimeZone(tzParam) ? tzParam : null,
    invalidTz: Boolean(tzParam && !isValidTimeZone(tzParam)),
    day: dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null,
    rawDay: dayParam,
    theme,
    start: parsedStart,
    duration: parsedDuration,
    team: PARTICIPATING_NATION_CODES.has(teamParam) ? teamParam : '',
  };
}

function getInitialTheme(urlTheme: ThemeMode | null): ThemeMode {
  if (urlTheme) return urlTheme;
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
  }
  return 'light';
}

export function App() {
  const initialParams = useMemo(() => readInitialParams(), []);
  const detectedTz = useMemo(() => detectVisitorTimeZone(), []);

  const [theme, setTheme] = useState<ThemeMode>(() =>
    getInitialTheme(initialParams.theme)
  );
  const [timeZone, setTimeZone] = useState<string>(
    () => initialParams.tz ?? getStoredTimeZone() ?? detectedTz
  );
  const [selectedNation, setSelectedNation] = useState<string>(initialParams.team);

  const { days } = useMemo(
    () => buildLocalTournamentDays(timeZone),
    [timeZone]
  );

  const initialDayOutOfRangeRef = useRef<boolean>(
    Boolean(
      initialParams.rawDay &&
        (!initialParams.day || !days.some((d) => d.dateKey === initialParams.day))
    )
  );
  const isDraggingRef = useRef<boolean>(false);
  const dragOriginRef = useRef<SnapUndoState | null>(null);
  const themeTouchedRef = useRef<boolean>(initialParams.theme !== null);
  const [urlCommitTick, setUrlCommitTick] = useState<number>(0);

  const defaultDayKey = useMemo(() => {
    if (initialParams.day && days.some((d) => d.dateKey === initialParams.day)) {
      return initialParams.day;
    }
    const firstGameDay = days.find((d) => !d.isRestDay);
    return firstGameDay?.dateKey ?? days[0].dateKey;
  }, [days, initialParams.day]);

  const initialDurationMin = useMemo(() => {
    if (
      initialParams.duration !== null &&
      initialParams.duration >= 150 &&
      initialParams.duration <= FULL_DAY_MINUTES
    ) {
      return initialParams.duration;
    }
    return DEFAULT_WINDOW_MINUTES;
  }, [initialParams.duration]);

  const [activeDayKey, setActiveDayKey] = useState<string>(defaultDayKey);
  const [windowDurationMin, setWindowDurationMin] = useState<number>(initialDurationMin);

  const [windowStartMin, setWindowStartMin] = useState<number>(() => {
    if (initialDurationMin >= FULL_DAY_MINUTES) {
      return 0;
    }
    if (
      initialParams.start !== null &&
      initialParams.start >= 0
    ) {
      return Math.min(initialParams.start, FULL_DAY_MINUTES - initialDurationMin);
    }
    const day = days.find((d) => d.dateKey === defaultDayKey) ?? days[0];
    if (day.games.length > 0) {
      return centerWindowOnGame(
        day.games[0].localMinutesFromMidnight,
        initialDurationMin,
        day.games[0].game.durationMinutes
      );
    }
    return Math.min(12 * 60, FULL_DAY_MINUTES - initialDurationMin);
  });

  const [snapMessage, setSnapMessage] = useState<string>('');
  const [snapCounter, setSnapCounter] = useState<number>(0);
  const [snapGhost, setSnapGhost] = useState<SnapGhostState | null>(null);
  const [snapUndoState, setSnapUndoState] = useState<SnapUndoState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'light' ? '#f4f7fb' : '#0b111b');
    }
    try {
      window.localStorage.setItem('rink-window-theme', theme);
    } catch {
      // Ignore private browsing restrictions
    }
  }, [theme]);

  const activeDay = useMemo(() => {
    const exact = days.find((d) => d.dateKey === activeDayKey);
    if (exact) return exact;
    return days.find((d) => !d.isRestDay) ?? days[0];
  }, [days, activeDayKey]);

  const tzAbbr = useMemo(() => {
    const refDate = activeDay.games[0]
      ? new Date(activeDay.games[0].game.utcStart)
      : new Date(GAMES[0].utcStart);
    return getTimeZoneAbbreviation(refDate, timeZone);
  }, [activeDay, timeZone]);

  const friendlyTzName = useMemo(
    () => formatFriendlyTimeZone(timeZone),
    [timeZone]
  );

  const matchingGames = useMemo(
    () => getGamesInWindow(activeDay.games, windowStartMin, windowDurationMin),
    [activeDay.games, windowStartMin, windowDurationMin]
  );

  const nextPlayDay = useMemo(() => {
    if (!activeDay.isRestDay) return null;
    const idx = days.findIndex((d) => d.dateKey === activeDay.dateKey);
    const nextDay =
      days.slice(idx + 1).find((d) => !d.isRestDay) ??
      days.find((d) => !d.isRestDay);
    if (!nextDay || nextDay.games.length === 0) return null;
    return nextDay;
  }, [activeDay, days]);

  const nextPuckLabel = useMemo(() => {
    if (!nextPlayDay) return undefined;
    return `${nextPlayDay.shortLabel} (${nextPlayDay.games[0].localTimeLabel})`;
  }, [nextPlayDay]);

  const selectedNationName = useMemo(() => {
    if (!selectedNation) return '';
    return (
      PARTICIPATING_NATIONS.find((n) => n.code === selectedNation)?.name ??
      selectedNation
    );
  }, [selectedNation]);

  const isAllTbdDay = useMemo(
    () =>
      activeDay.games.length > 0 &&
      activeDay.games.every((gv) => gv.game.away.isTbd && gv.game.home.isTbd),
    [activeDay.games]
  );

  const hasNationOnActiveDay = useMemo(
    () =>
      Boolean(selectedNation) &&
      activeDay.games.some(
        (gv) =>
          gv.game.away.code === selectedNation ||
          gv.game.home.code === selectedNation
      ),
    [activeDay.games, selectedNation]
  );

  const showNationOffdayCue =
    Boolean(selectedNation) &&
    !activeDay.isRestDay &&
    !isAllTbdDay &&
    !hasNationOnActiveDay;

  const nextNationTarget = useMemo(() => {
    if (!selectedNation) return null;
    const idx = days.findIndex((d) => d.dateKey === activeDay.dateKey);
    const ordered = [...days.slice(idx + 1), ...days.slice(0, idx)];
    for (const day of ordered) {
      const matchGame = day.games.find(
        (gv) =>
          gv.game.away.code === selectedNation ||
          gv.game.home.code === selectedNation
      );
      if (matchGame) {
        return { day, game: matchGame };
      }
    }
    return null;
  }, [days, activeDay.dateKey, selectedNation]);

  const isAtTournamentEnd = useMemo(() => {
    const lastGameDay = [...days].reverse().find((d) => !d.isRestDay);
    if (!lastGameDay || activeDay.dateKey !== lastGameDay.dateKey) {
      return false;
    }
    if (windowDurationMin >= FULL_DAY_MINUTES) {
      return true;
    }
    const finalGame =
      lastGameDay.games.find((gv) => gv.game.id === 'g29') ??
      lastGameDay.games[lastGameDay.games.length - 1];
    if (!finalGame) return false;
    if (matchingGames.some((gv) => gv.game.id === finalGame.game.id)) {
      return true;
    }
    return windowStartMin >= finalGame.localMinutesFromMidnight;
  }, [days, activeDay.dateKey, windowDurationMin, matchingGames, windowStartMin]);

  const detectedTimezoneOptions = useMemo(() => {
    const curatedIds = new Set(CURATED_TIMEZONES.map((item) => item.id));
    const extras: { id: string; label: string }[] = [];
    if (!curatedIds.has(timeZone)) {
      extras.push({
        id: timeZone,
        label:
          timeZone === detectedTz
            ? `Local (${formatFriendlyTimeZone(timeZone)})`
            : formatFriendlyTimeZone(timeZone),
      });
    }
    if (detectedTz !== timeZone && !curatedIds.has(detectedTz)) {
      extras.push({
        id: detectedTz,
        label: `Local (${formatFriendlyTimeZone(detectedTz)})`,
      });
    }
    return extras;
  }, [detectedTz, timeZone]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    setToast({ message, tone });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, TOAST_DWELL_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (initialParams.invalidTz && initialDayOutOfRangeRef.current) {
      showToast(
        'Requested timezone and date are outside the schedule, showing fallback defaults.',
        'warning'
      );
    } else if (initialParams.invalidTz) {
      showToast(
        'Unknown timezone requested, showing your local timezone instead.',
        'warning'
      );
    } else if (initialDayOutOfRangeRef.current) {
      showToast(
        'Requested date is outside the tournament schedule, showing opening day.',
        'warning'
      );
    }
  }, [initialParams.invalidTz, showToast]);

  useEffect(() => {
    if (typeof window === 'undefined' || isDraggingRef.current) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tz', timeZone);
      url.searchParams.set('day', activeDay.dateKey);
      url.searchParams.set('start', String(windowStartMin));
      url.searchParams.set('duration', String(windowDurationMin));
      if (selectedNation) {
        url.searchParams.set('team', selectedNation);
      } else {
        url.searchParams.delete('team');
      }
      if (themeTouchedRef.current || url.searchParams.has('theme')) {
        url.searchParams.set('theme', theme);
      }
      const nextRelative = `${url.pathname}${url.search}${url.hash}`;
      const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextRelative !== currentRelative) {
        window.history.replaceState(null, '', nextRelative);
      }
    } catch {
      // Ignore history API restrictions
    }
  }, [
    timeZone,
    activeDay.dateKey,
    windowStartMin,
    windowDurationMin,
    selectedNation,
    theme,
    urlCommitTick,
  ]);

  const handleSelectDay = (dateKey: string) => {
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setSnapUndoState(null);
    setActiveDayKey(dateKey);
    const targetDay = days.find((d) => d.dateKey === dateKey);
    if (targetDay && targetDay.games.length > 0) {
      const fitsExisting = getGamesInWindow(
        targetDay.games,
        windowStartMin,
        windowDurationMin
      );
      if (fitsExisting.length === 0) {
        const nextStart = centerWindowOnGame(
          targetDay.games[0].localMinutesFromMidnight,
          windowDurationMin
        );
        setWindowStartMin(nextStart);
        setSnapMessage(
          `Centered on ${targetDay.games[0].localTimeLabel} (${targetDay.games[0].game.away.code} vs ${targetDay.games[0].game.home.code})`
        );
      } else {
        setSnapMessage('');
      }
    } else {
      setSnapMessage('');
    }
  };

  const handleTimeZoneChange = (nextTz: string) => {
    if (!isValidTimeZone(nextTz)) return;
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setSnapUndoState(null);
    try {
      window.localStorage.setItem(TZ_STORAGE_KEY, nextTz);
    } catch {
      // Ignore private browsing restrictions
    }
    setTimeZone(nextTz);
    const rebuilt = buildLocalTournamentDays(nextTz);
    const sameDay = rebuilt.days.find((d) => d.dateKey === activeDay.dateKey);
    const chosenDay =
      sameDay && sameDay.games.length > 0
        ? sameDay
        : rebuilt.days.find((d) => !d.isRestDay) ?? rebuilt.days[0];
    setActiveDayKey(chosenDay.dateKey);
    if (chosenDay.games.length > 0) {
      setWindowStartMin(
        centerWindowOnGame(
          chosenDay.games[0].localMinutesFromMidnight,
          windowDurationMin
        )
      );
    }
    setSnapMessage('');
  };

  const handleDragChange = (nextStart: number, nextDuration: number) => {
    if (!isDraggingRef.current) {
      dragOriginRef.current = {
        dayKey: activeDay.dateKey,
        startMin: windowStartMin,
        durationMin: windowDurationMin,
      };
    }
    isDraggingRef.current = true;
    setWindowStartMin(nextStart);
    setWindowDurationMin(nextDuration);
    setSnapMessage('');
  };

  const handleDragCommit = (
    finalStart: number,
    finalDuration: number,
    direction: SnapDirection = 'forward',
    recordUndo = true
  ) => {
    const origin: SnapUndoState = dragOriginRef.current ?? {
      dayKey: activeDay.dateKey,
      startMin: windowStartMin,
      durationMin: windowDurationMin,
    };
    dragOriginRef.current = null;
    isDraggingRef.current = false;
    setUrlCommitTick((t) => t + 1);
    const snap = resolveMagneticSnap(
      days,
      activeDay.dateKey,
      finalStart,
      finalDuration,
      direction
    );

    if (snap.snapped) {
      const nextCounter = snapCounter + 1;
      setSnapUndoState(recordUndo ? origin : null);
      setSnapGhost({
        id: nextCounter,
        startMin: finalStart,
        durationMin: finalDuration,
      });
      setSnapCounter(nextCounter);
      setActiveDayKey(snap.dayKey);
      setWindowStartMin(snap.windowStartMin);
      setWindowDurationMin(snap.windowDurationMin);
      setSnapMessage(snap.reason);
      return;
    }

    setSnapUndoState(null);
    setWindowStartMin(finalStart);
    setWindowDurationMin(finalDuration);
    setSnapMessage('');
  };

  const handleSelectDuration = (nextDuration: number) => {
    if (activeDay.isRestDay) return;
    dragOriginRef.current = null;
    setSnapUndoState(null);
    const clampedStart =
      nextDuration >= FULL_DAY_MINUTES
        ? 0
        : Math.min(windowStartMin, FULL_DAY_MINUTES - nextDuration);
    handleDragCommit(clampedStart, nextDuration, 'forward', false);
  };

  const handleSelectPuck = (gv: LocalGameView) => {
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setSnapUndoState(null);
    const duration =
      windowDurationMin >= FULL_DAY_MINUTES
        ? DEFAULT_WINDOW_MINUTES
        : windowDurationMin;
    const nextStart = centerWindowOnGame(gv.localMinutesFromMidnight, duration);
    setWindowDurationMin(duration);
    setWindowStartMin(nextStart);
    setSnapCounter((c) => c + 1);
    setSnapMessage(
      `Locked on ${gv.localTimeLabel} (${gv.game.away.code} vs ${gv.game.home.code})`
    );
  };

  const handleUndoSnap = () => {
    if (!snapUndoState) return;
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setActiveDayKey(snapUndoState.dayKey);
    setWindowStartMin(snapUndoState.startMin);
    setWindowDurationMin(snapUndoState.durationMin);
    setSnapUndoState(null);
    setSnapGhost(null);
    setSnapMessage('Restored previous window.');
  };

  const handleJumpNextPuck = () => {
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    const previousWindow: SnapUndoState = {
      dayKey: activeDay.dateKey,
      startMin: windowStartMin,
      durationMin: windowDurationMin,
    };
    const matchedIds = new Set(matchingGames.map((g) => g.game.id));
    const lastMatchedStart =
      matchingGames.length > 0
        ? matchingGames[matchingGames.length - 1].localMinutesFromMidnight
        : windowStartMin - 1;
    const laterSameDay = activeDay.games.find(
      (gv) =>
        !matchedIds.has(gv.game.id) &&
        gv.localMinutesFromMidnight > lastMatchedStart
    );
    const isFullDay = windowDurationMin >= FULL_DAY_MINUTES;
    const targetDuration = isFullDay ? FULL_DAY_MINUTES : windowDurationMin;

    if (laterSameDay) {
      const nextStart = centerWindowOnGame(
        laterSameDay.localMinutesFromMidnight,
        targetDuration,
        laterSameDay.game.durationMinutes
      );
      setSnapUndoState(previousWindow);
      setSnapGhost({
        id: snapCounter + 1,
        startMin: windowStartMin,
        durationMin: windowDurationMin,
      });
      setSnapCounter((c) => c + 1);
      setWindowDurationMin(targetDuration);
      setWindowStartMin(nextStart);
      setSnapMessage(
        `Snapped to next puck drop: ${laterSameDay.localTimeLabel} (${laterSameDay.game.away.code} vs ${laterSameDay.game.home.code})`
      );
      return;
    }

    const idx = days.findIndex((d) => d.dateKey === activeDay.dateKey);
    const upcomingDay = days.slice(idx + 1).find((d) => !d.isRestDay);
    const wrappedToStart = !upcomingDay;
    const nextDay = upcomingDay ?? days.find((d) => !d.isRestDay);
    if (nextDay && nextDay.games.length > 0) {
      const firstGame = nextDay.games[0];
      setSnapUndoState(previousWindow);
      setSnapCounter((c) => c + 1);
      setActiveDayKey(nextDay.dateKey);
      setWindowDurationMin(targetDuration);
      setWindowStartMin(
        isFullDay
          ? 0
          : centerWindowOnGame(
              firstGame.localMinutesFromMidnight,
              targetDuration,
              firstGame.game.durationMinutes
            )
      );
      setSnapMessage(
        wrappedToStart
          ? `End of tournament reached. Wrapped to Opening Day: ${nextDay.shortLabel} at ${firstGame.localTimeLabel} (${firstGame.game.away.code} vs ${firstGame.game.home.code})`
          : `Jumped to ${nextDay.shortLabel} at ${firstGame.localTimeLabel} (${firstGame.game.away.code} vs ${firstGame.game.home.code})`
      );
    }
  };

  const handleJumpToNationGame = () => {
    if (!nextNationTarget) return;
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setSnapUndoState({
      dayKey: activeDay.dateKey,
      startMin: windowStartMin,
      durationMin: windowDurationMin,
    });
    const isFullDay = windowDurationMin >= FULL_DAY_MINUTES;
    const targetDuration = isFullDay ? FULL_DAY_MINUTES : windowDurationMin;
    const { day, game } = nextNationTarget;
    setSnapCounter((c) => c + 1);
    setActiveDayKey(day.dateKey);
    setWindowDurationMin(targetDuration);
    setWindowStartMin(
      isFullDay
        ? 0
        : centerWindowOnGame(
            game.localMinutesFromMidnight,
            targetDuration,
            game.game.durationMinutes
          )
    );
    setSnapMessage(
      `Jumped to ${day.shortLabel} at ${game.localTimeLabel} (${game.game.away.code} vs ${game.game.home.code})`
    );
  };

  const handleShareView = async (): Promise<'copied' | 'fallback'> => {
    const url = new URL(window.location.href);
    url.searchParams.set('tz', timeZone);
    url.searchParams.set('day', activeDay.dateKey);
    url.searchParams.set('start', String(windowStartMin));
    url.searchParams.set('duration', String(windowDurationMin));
    url.searchParams.set('theme', theme);
    if (selectedNation) {
      url.searchParams.set('team', selectedNation);
    } else {
      url.searchParams.delete('team');
    }
    const shareStr = url.toString();
    try {
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch {
      // Ignore history API limitations
    }
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('unavailable');
      }
      await navigator.clipboard.writeText(shareStr);
      showToast('Shareable window link copied.', 'success');
      return 'copied';
    } catch {
      showToast('Link updated in address bar to copy.', 'warning');
      return 'fallback';
    }
  };

  const handleDownloadAllIcs = () => {
    if (matchingGames.length === 0) return;
    downloadMultiGameIcs(
      matchingGames.map((gv) => gv.game),
      activeDay.dateKey
    );
    showToast(
      `Calendar file ready for ${matchingGames.length} games, open it to add all reminders.`
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <header className="topbar">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 64 64" fill="none">
                <rect
                  x="6"
                  y="14"
                  width="52"
                  height="36"
                  rx="14"
                  fill="none"
                  stroke="var(--border-ink)"
                  strokeWidth="4.5"
                />
                <line
                  x1="22"
                  y1="15"
                  x2="22"
                  y2="49"
                  stroke="var(--ice-line-blue)"
                  strokeWidth="3"
                />
                <line
                  x1="42"
                  y1="15"
                  x2="42"
                  y2="49"
                  stroke="var(--ice-line-blue)"
                  strokeWidth="3"
                />
                <line
                  x1="32"
                  y1="15"
                  x2="32"
                  y2="49"
                  stroke="var(--accent-signal)"
                  strokeWidth="4"
                />
                <circle
                  cx="32"
                  cy="32"
                  r="5.5"
                  fill="var(--accent-signal)"
                  stroke="var(--border-ink)"
                  strokeWidth="2.5"
                />
              </svg>
            </div>
            <div>
              <h1 className="brand-title">Rink Window</h1>
              <p className="brand-subtitle">
                2027 World Juniors, Edmonton and Red Deer
              </p>
            </div>
          </div>

          <div className="topbar-controls">
            <label className="tz-picker">
              <Globe size={15} className="tz-globe" aria-hidden="true" />
              <select
                className="tz-select"
                data-testid="timezone-select"
                aria-label="Local timezone"
                value={timeZone}
                onChange={(e) => handleTimeZoneChange(e.target.value)}
              >
                {detectedTimezoneOptions.length > 0 && (
                  <optgroup label="Detected">
                    {detectedTimezoneOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {TIMEZONE_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <ChevronDown size={14} className="tz-chevron" aria-hidden="true" />
            </label>

            <div
              className="nation-picker"
              data-active={selectedNation ? 'true' : 'false'}
            >
              <span className="nation-picker-label">Highlight</span>
              <select
                className="nation-select"
                data-testid="nation-select"
                aria-label="Highlight team"
                value={selectedNation}
                onChange={(e) => {
                  isDraggingRef.current = false;
                  setSelectedNation(e.target.value);
                }}
              >
                <option value="">All teams</option>
                {PARTICIPATING_NATIONS.map((nation) => (
                  <option key={nation.code} value={nation.code}>
                    {nation.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="nation-chevron" aria-hidden="true" />
              {selectedNation && (
                <button
                  type="button"
                  className="nation-clear-btn"
                  data-testid="nation-clear-btn"
                  aria-label="Clear team highlight"
                  onClick={() => {
                    isDraggingRef.current = false;
                    setSelectedNation('');
                  }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              className="theme-btn"
              data-testid="theme-toggle"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              onClick={() => {
                themeTouchedRef.current = true;
                setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
              }}
            >
              {theme === 'dark' ? (
                <>
                  <Sun size={15} aria-hidden="true" />
                  <span>Light mode</span>
                </>
              ) : (
                <>
                  <Moon size={15} aria-hidden="true" />
                  <span>Dark mode</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="app-main">
          <DayStrip
            days={days}
            activeDayKey={activeDay.dateKey}
            highlightedNation={selectedNation}
            onSelectDay={handleSelectDay}
          />

          <div
            id="rink-schedule-panel"
            className="schedule-panel"
            role="tabpanel"
            aria-labelledby={`day-tab-${activeDay.dateKey}`}
          >
            <RinkTimeline
              activeDay={activeDay}
              windowStartMin={windowStartMin}
              windowDurationMin={windowDurationMin}
              tzAbbr={tzAbbr}
              snapMessage={snapMessage}
              snapCounter={snapCounter}
              snapGhost={snapGhost}
              highlightedNation={selectedNation}
              nextPuckLabel={nextPuckLabel}
              canUndoSnap={snapUndoState !== null}
              onUndoSnap={handleUndoSnap}
              isAtTournamentEnd={isAtTournamentEnd}
              showEmptyRecoveryCard={!activeDay.isRestDay && matchingGames.length === 0}
              onDragChange={handleDragChange}
              onDragCommit={handleDragCommit}
              onSelectDuration={handleSelectDuration}
              onSelectPuck={handleSelectPuck}
              onJumpNextPuck={handleJumpNextPuck}
              onShareView={handleShareView}
            />

          <section className="results-section" aria-label="Matching games">
            <div className="results-header">
              <div className="results-heading-group">
                <h2 className="results-title" data-testid="results-heading">
                  {activeDay.isRestDay
                    ? 'Rest day'
                    : matchingGames.length > 0
                      ? `${matchingGames.length} game${matchingGames.length === 1 ? '' : 's'} fit${matchingGames.length === 1 ? 's' : ''} your window`
                      : 'No games fit this window'}
                </h2>
                <div className="results-cues">
                  <span className="results-meta tabular">
                    {activeDay.shortLabel}, {friendlyTzName} ({tzAbbr})
                  </span>
                  {!activeDay.isRestDay && matchingGames.length > 0 && (
                    <span className="results-reminder-note">15m reminder included</span>
                  )}
                </div>
              </div>

              {matchingGames.length > 1 && (
                <div className="results-actions">
                  <button
                    type="button"
                    className="ghost-action-btn batch-ics-btn"
                    data-testid="batch-ics-btn"
                    onClick={handleDownloadAllIcs}
                  >
                    <CalendarPlus size={14} aria-hidden="true" />
                    <span>Add all {matchingGames.length} games (.ics)</span>
                  </button>
                </div>
              )}
            </div>

            {showNationOffdayCue && (
              <div className="nation-offday-cue" data-testid="nation-offday-cue">
                <span>
                  {selectedNationName} has no scheduled games on {activeDay.shortLabel}.
                </span>
                {nextNationTarget && (
                  <button
                    type="button"
                    className="nation-jump-btn"
                    data-testid="nation-jump-btn"
                    onClick={handleJumpToNationGame}
                  >
                    Jump to {nextNationTarget.day.shortLabel}
                  </button>
                )}
              </div>
            )}

            <div className="games-list" data-testid="games-list">
              <AnimatePresence mode="popLayout" initial={false}>
                {matchingGames.length > 0 ? (
                  matchingGames.map((gv, idx) => (
                    <GameCard
                      key={gv.game.id}
                      view={gv}
                      index={idx}
                      visitorTimeZone={timeZone}
                      isHighlighted={
                        Boolean(selectedNation) &&
                        (gv.game.away.code === selectedNation ||
                          gv.game.home.code === selectedNation)
                      }
                      onCalendarConfirmed={showToast}
                    />
                  ))
                ) : (
                  <motion.div
                    key="empty-window-card"
                    layout="position"
                    className="empty-window-card"
                    data-testid="empty-window-card"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6, transition: { duration: 0.1 } }}
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  >
                    <div className="empty-window-copy">
                      <h3>
                        {activeDay.isRestDay
                          ? 'Tournament rest day'
                          : 'Ice is quiet during this slot'}
                      </h3>
                      <p>
                        {activeDay.isRestDay
                          ? nextPlayDay
                            ? `${activeDay.longLabel} is a tournament rest day. Play resumes ${nextPlayDay.shortLabel} with ${nextPlayDay.games.length} ${nextPlayDay.games.length === 1 ? 'game' : 'games'} starting at ${nextPlayDay.games[0].localTimeLabel}.`
                            : `${activeDay.longLabel} is a tournament rest day with no scheduled puck drops.`
                          : 'No full 2.5h games fit this window. Drag toward a puck on the ice, widen your window, or jump to the next scheduled puck drop.'}
                      </p>
                    </div>
                    {!activeDay.isRestDay && (
                      <div className="empty-window-actions">
                        <button
                          type="button"
                          className="cal-btn cal-btn-primary"
                          onClick={handleJumpNextPuck}
                        >
                          Jump to next puck drop
                        </button>
                        {activeDay.games.length > 0 && (
                          <button
                            type="button"
                            className="cal-btn cal-btn-secondary"
                            data-testid="empty-show-all-btn"
                            onClick={() => handleSelectDuration(FULL_DAY_MINUTES)}
                          >
                            Show all {activeDay.games.length}{' '}
                            {activeDay.games.length === 1 ? 'game' : 'games'}
                          </button>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </section>
          </div>
        </main>

        <footer className="site-footer">
          <span>
            {TOURNAMENT_META.sourceAttribution} Zero scores, zero spoilers, zero accounts.
          </span>
          <div className="footer-links">
            <a
              href={TOURNAMENT_META.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              IIHF 2027 Tournament
            </a>
            <a
              href={TOURNAMENT_META.hockeyCanadaUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Hockey Canada Schedule
            </a>
          </div>
        </footer>

        <div className="toast-portal" aria-live="polite">
          <AnimatePresence>
            {toast && (
              <motion.div
                key={`${toast.tone}:${toast.message}`}
                className="toast-banner"
                data-testid="calendar-toast"
                data-tone={toast.tone}
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              >
                {toast.tone === 'warning' ? (
                  <AlertTriangle size={17} className="toast-icon" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={17} className="toast-icon" aria-hidden="true" />
                )}
                <span>{toast.message}</span>
                <button
                  type="button"
                  className="toast-dismiss-btn"
                  aria-label="Dismiss notification"
                  onClick={dismissToast}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}

export default App;

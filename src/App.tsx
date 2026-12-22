import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  HelpCircle,
  Moon,
  Printer,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { GAMES, TOURNAMENT_META, type TournamentGame } from './data/schedule';
import {
  buildTeamIcsFilename,
  DEFAULT_REMINDER_MINUTES,
  downloadMultiGameIcs,
  formatReminderCue,
  isValidReminderMinutes,
  REMINDER_OPTIONS,
  type ReminderMinutes,
} from './lib/ics';
import {
  copyTextToClipboard,
  formatGameSnippet,
  formatWindowSnippet,
  getGameMatchupDisplay,
} from './lib/share';
import {
  buildLocalTournamentDays,
  centerWindowOnGame,
  detectVisitorTimeZone,
  formatFriendlyTimeZone,
  getGamesInWindow,
  getTimeZoneAbbreviation,
  isDefault24hTimeZone,
  isValidTimeZone,
  resolveMagneticSnap,
  type ClockFormat,
  type LocalGameView,
  type SnapDirection,
} from './lib/time';
import { DayStrip } from './components/DayStrip';
import { RinkTimeline, type SnapGhostState } from './components/RinkTimeline';
import { GameCard } from './components/GameCard';
import { PrintScheduleSheet } from './components/PrintScheduleSheet';
import { SubscribeFeeds } from './components/SubscribeFeeds';
import { CalendarBuilderModal } from './components/CalendarBuilderModal';
import { reconcileLandingPath, resolveLandingRoute, type LandingRoute } from './lib/landingRoutes';
import { CalendarImportHelpPanel } from './components/CalendarImportHelp';
import { TimeZoneCombobox } from './components/TimeZoneCombobox';
import { NextPuckCountdown } from './components/NextPuckCountdown';

type ThemeMode = 'dark' | 'light';
type ToastTone = 'success' | 'warning';
type SnapFeedbackKind = 'snap' | 'info';

interface ToastState {
  message: string;
  tone: ToastTone;
}

interface SnapFeedbackState {
  message: string;
  kind: SnapFeedbackKind;
}

interface SnapUndoState {
  dayKey: string;
  startMin: number;
  durationMin: number;
}

const FULL_DAY_MINUTES = 1440;
const DEFAULT_WINDOW_MINUTES = 240;
const TZ_STORAGE_KEY = 'rink-window-tz';
const CLOCK_STORAGE_KEY = 'rink-window-clock';
const REMINDER_STORAGE_KEY = 'rink-window-reminder';
const TOAST_DWELL_MS = 4500;

const NATION_GROUPS = (['Group A', 'Group B'] as const).map((groupLabel) => {
  const map = new Map<string, (typeof GAMES)[number]['away']>();
  for (const game of GAMES) {
    if (game.group !== groupLabel) continue;
    for (const team of [game.away, game.home]) {
      if (!team.isTbd && !map.has(team.code)) {
        map.set(team.code, team);
      }
    }
  }
  return {
    label: groupLabel,
    teams: Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };
});

const PARTICIPATING_NATIONS = NATION_GROUPS.flatMap((group) => group.teams).sort((a, b) =>
  a.name.localeCompare(b.name)
);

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

function getStoredClockFormat(): ClockFormat | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(CLOCK_STORAGE_KEY);
    return saved === '12h' || saved === '24h' ? saved : null;
  } catch {
    return null;
  }
}

function getStoredReminderMinutes(): ReminderMinutes {
  if (typeof window === 'undefined') return DEFAULT_REMINDER_MINUTES;
  try {
    const saved = window.localStorage.getItem(REMINDER_STORAGE_KEY);
    if (saved === null) return DEFAULT_REMINDER_MINUTES;
    const parsed = Number(saved);
    return Number.isInteger(parsed) && isValidReminderMinutes(parsed)
      ? parsed
      : DEFAULT_REMINDER_MINUTES;
  } catch {
    return DEFAULT_REMINDER_MINUTES;
  }
}

function formatInvalidParamList(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? '';
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`;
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
      invalidStart: false,
      duration: null as number | null,
      invalidDuration: false,
      team: '',
      invalidTeam: false,
      clock: null as ClockFormat | null,
      invalidClock: false,
      landingKind: null as LandingRoute['kind'] | null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const tzParam = params.get('tz');
  const dayParam = params.get('day');
  const themeParam = params.get('theme');
  const startParam = params.get('start');
  const durParam = params.get('duration');
  const teamParam = params.get('team');
  const clockParam = params.get('clock');

  const theme: ThemeMode | null =
    themeParam === 'light' || themeParam === 'dark' ? themeParam : null;

  const trimmedTz = tzParam?.trim() ?? '';
  const tz = trimmedTz && isValidTimeZone(trimmedTz) ? trimmedTz : null;
  const invalidTz = tzParam !== null && tz === null;

  let start: number | null = null;
  let invalidStart = false;
  if (startParam !== null) {
    const rawNum = startParam.trim() === '' ? Number.NaN : Number(startParam);
    if (Number.isFinite(rawNum) && rawNum >= 0 && rawNum < FULL_DAY_MINUTES) {
      start = Math.round(rawNum);
    } else {
      invalidStart = true;
    }
  }

  let duration: number | null = null;
  let invalidDuration = false;
  if (durParam !== null) {
    const rawNum = durParam.trim() === '' ? Number.NaN : Number(durParam);
    if (Number.isFinite(rawNum) && rawNum >= 150 && rawNum <= FULL_DAY_MINUTES) {
      duration = Math.round(rawNum);
    } else {
      invalidDuration = true;
    }
  }

  // Clean-URL landing pages (/canada, /calendar, ...): the path supplies the nation unless an
  // explicit, valid ?team= query overrides it.
  const landingRoute = resolveLandingRoute(window.location.pathname);
  const landingTeam =
    landingRoute?.kind === 'nation' && PARTICIPATING_NATION_CODES.has(landingRoute.team.code)
      ? landingRoute.team.code
      : '';

  const normalizedTeam = teamParam?.trim().toUpperCase() ?? '';
  const queryTeam = PARTICIPATING_NATION_CODES.has(normalizedTeam) ? normalizedTeam : '';
  const team = queryTeam || landingTeam;
  const invalidTeam = teamParam !== null && team === '';

  let clock: ClockFormat | null = null;
  let invalidClock = false;
  if (clockParam !== null) {
    const normalizedClock = clockParam.trim().toLowerCase();
    if (normalizedClock === '24' || normalizedClock === '24h') {
      clock = '24h';
    } else if (normalizedClock === '12' || normalizedClock === '12h') {
      clock = '12h';
    } else {
      invalidClock = true;
    }
  }

  return {
    tz,
    invalidTz,
    day: dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null,
    rawDay: dayParam,
    theme,
    start,
    invalidStart,
    duration,
    invalidDuration,
    team,
    invalidTeam,
    clock,
    invalidClock,
    landingKind: landingRoute?.kind ?? null,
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
  const storedClockFormat = useMemo(() => getStoredClockFormat(), []);

  const [theme, setTheme] = useState<ThemeMode>(() =>
    getInitialTheme(initialParams.theme)
  );
  const [timeZone, setTimeZone] = useState<string>(
    () => initialParams.tz ?? getStoredTimeZone() ?? detectedTz
  );
  const [clockFormat, setClockFormat] = useState<ClockFormat>(
    () => initialParams.clock ?? storedClockFormat ?? '12h'
  );
  const [selectedNation, setSelectedNation] = useState<string>(initialParams.team);
  const [reminderMinutes, setReminderMinutes] = useState<ReminderMinutes>(() =>
    getStoredReminderMinutes()
  );
  const [builderOpen, setBuilderOpen] = useState<boolean>(false);
  const [importHelpOpen, setImportHelpOpen] = useState<boolean>(false);
  const importHelpBtnRef = useRef<HTMLButtonElement | null>(null);

  const { days } = useMemo(
    () => buildLocalTournamentDays(timeZone, clockFormat),
    [timeZone, clockFormat]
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
  const clockManuallySetRef = useRef<boolean>(
    initialParams.clock !== null || storedClockFormat !== null
  );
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
      initialParams.start >= 0 &&
      initialParams.start < FULL_DAY_MINUTES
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

  const [snapFeedback, setSnapFeedback] = useState<SnapFeedbackState | null>(null);
  const [snapCounter, setSnapCounter] = useState<number>(0);
  const [snapGhost, setSnapGhost] = useState<SnapGhostState | null>(null);
  const [snapUndoState, setSnapUndoState] = useState<SnapUndoState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [toastPaused, setToastPaused] = useState<boolean>(false);
  const toastHoveredRef = useRef<boolean>(false);
  const toastFocusedRef = useRef<boolean>(false);
  const toastTimerRef = useRef<number | null>(null);
  const [windowCopyState, setWindowCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const windowCopyTimerRef = useRef<number | null>(null);
  const [fallbackSnippet, setFallbackSnippet] = useState<{ title: string; text: string } | null>(null);
  const fallbackTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    return () => {
      if (windowCopyTimerRef.current !== null) {
        window.clearTimeout(windowCopyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!fallbackSnippet) return;
    const textarea = fallbackTextareaRef.current;
    if (textarea) {
      textarea.focus();
      textarea.select();
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFallbackSnippet(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fallbackSnippet]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'light' ? '#f4f7fb' : '#0c0c0d');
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

  const orderedMatchingGames = useMemo(() => {
    if (!selectedNation) return matchingGames;
    const highlighted: LocalGameView[] = [];
    const others: LocalGameView[] = [];
    for (const gv of matchingGames) {
      if (
        gv.game.away.code === selectedNation ||
        gv.game.home.code === selectedNation
      ) {
        highlighted.push(gv);
      } else {
        others.push(gv);
      }
    }
    return [...highlighted, ...others];
  }, [matchingGames, selectedNation]);

  const nationTournamentGames = useMemo(() => {
    if (!selectedNation) return [];
    return GAMES.filter(
      (g) => g.away.code === selectedNation || g.home.code === selectedNation
    );
  }, [selectedNation]);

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

  const nextPlayDaySummary = useMemo(() => {
    if (!nextPlayDay) return undefined;
    const count = nextPlayDay.games.length;
    return `Play resumes ${nextPlayDay.shortLabel} with ${count} ${count === 1 ? 'game' : 'games'} starting at ${nextPlayDay.games[0].localTimeLabel}.`;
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

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    toastHoveredRef.current = false;
    toastFocusedRef.current = false;
    setToastPaused(false);
    setToast(null);
  }, []);

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    toastHoveredRef.current = false;
    toastFocusedRef.current = false;
    setToastPaused(false);
    setToast({ message, tone });
  }, []);

  const syncToastPaused = useCallback(() => {
    setToastPaused(toastHoveredRef.current || toastFocusedRef.current);
  }, []);

  useEffect(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (!toast || toast.tone === 'warning' || toastPaused) {
      return;
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, TOAST_DWELL_MS);
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [toast, toastPaused]);

  useEffect(() => {
    const invalidLabels: string[] = [];
    if (initialParams.invalidTz) invalidLabels.push('timezone');
    if (initialDayOutOfRangeRef.current) invalidLabels.push('date');
    if (initialParams.invalidTeam) invalidLabels.push('team');
    if (initialParams.invalidStart) invalidLabels.push('start time');
    if (initialParams.invalidDuration) invalidLabels.push('window length');
    if (initialParams.invalidClock) invalidLabels.push('clock format');

    if (invalidLabels.length === 0) return;

    if (invalidLabels.length === 1) {
      const only = invalidLabels[0];
      if (only === 'timezone') {
        showToast(
          'Unknown timezone requested, showing your local timezone instead.',
          'warning'
        );
      } else if (only === 'date') {
        showToast(
          'Requested date is outside the tournament schedule, showing opening day.',
          'warning'
        );
      } else if (only === 'team') {
        showToast(
          'Unknown team code requested, showing all teams instead.',
          'warning'
        );
      } else if (only === 'start time') {
        showToast(
          'Requested start time is out of range, centered on the first game instead.',
          'warning'
        );
      } else if (only === 'window length') {
        showToast(
          'Requested window length is out of range, using the default 4-hour window.',
          'warning'
        );
      } else {
        showToast(
          'Unknown clock format requested, using the default clock setting.',
          'warning'
        );
      }
      return;
    }

    showToast(
      `Invalid link parameters (${formatInvalidParamList(invalidLabels)}), showing fallback defaults.`,
      'warning'
    );
  }, [
    initialParams.invalidClock,
    initialParams.invalidDuration,
    initialParams.invalidStart,
    initialParams.invalidTeam,
    initialParams.invalidTz,
    showToast,
  ]);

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
      if (clockFormat === '24h') {
        url.searchParams.set('clock', '24');
      } else if (clockManuallySetRef.current && isDefault24hTimeZone(timeZone)) {
        url.searchParams.set('clock', '12');
      } else {
        url.searchParams.delete('clock');
      }
      if (themeTouchedRef.current || url.searchParams.has('theme')) {
        url.searchParams.set('theme', theme);
      }
      reconcileLandingPath(url, selectedNation);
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
    clockFormat,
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
          windowDurationMin,
          targetDay.games[0].game.durationMinutes
        );
        setWindowStartMin(nextStart);
        setSnapFeedback({
          message: `Centered on ${targetDay.games[0].localTimeLabel} (${targetDay.games[0].game.away.code} vs ${targetDay.games[0].game.home.code})`,
          kind: 'info',
        });
      } else {
        setSnapFeedback(null);
      }
    } else {
      setSnapFeedback(null);
    }
  };

  const handleToggleClockFormat = () => {
    clockManuallySetRef.current = true;
    setClockFormat((prev) => {
      const next: ClockFormat = prev === '24h' ? '12h' : '24h';
      try {
        window.localStorage.setItem(CLOCK_STORAGE_KEY, next);
      } catch {
        // Ignore private browsing restrictions
      }
      return next;
    });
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
    let nextClockFormat = clockFormat;
    if (!clockManuallySetRef.current) {
      nextClockFormat = isDefault24hTimeZone(nextTz) ? '24h' : '12h';
      setClockFormat(nextClockFormat);
    }
    setTimeZone(nextTz);
    const rebuilt = buildLocalTournamentDays(nextTz, nextClockFormat);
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
          windowDurationMin,
          chosenDay.games[0].game.durationMinutes
        )
      );
    }
    setSnapFeedback(null);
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
    setSnapFeedback(null);
  };

  const handleDragCancel = useCallback(() => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    if (isDraggingRef.current && origin) {
      isDraggingRef.current = false;
      setActiveDayKey(origin.dayKey);
      setWindowStartMin(origin.startMin);
      setWindowDurationMin(origin.durationMin);
      setSnapFeedback(null);
      return;
    }
    isDraggingRef.current = false;
  }, []);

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
      setSnapFeedback({ message: snap.reason, kind: 'snap' });
      return;
    }

    setSnapUndoState(null);
    setWindowStartMin(finalStart);
    setWindowDurationMin(finalDuration);
    setSnapFeedback(null);
  };

  const handleSelectDuration = (nextDuration: number) => {
    if (activeDay.isRestDay) return;
    isDraggingRef.current = false;
    dragOriginRef.current = null;

    if (nextDuration >= FULL_DAY_MINUTES) {
      setSnapUndoState(null);
      setWindowDurationMin(FULL_DAY_MINUTES);
      setWindowStartMin(0);
      setSnapFeedback(null);
      return;
    }

    if (nextDuration < windowDurationMin && matchingGames.length > 0) {
      const anchorGame = matchingGames[0];
      const centeredStart = Math.max(
        0,
        Math.min(
          FULL_DAY_MINUTES - nextDuration,
          centerWindowOnGame(
            anchorGame.localMinutesFromMidnight,
            nextDuration,
            anchorGame.game.durationMinutes
          )
        )
      );
      setSnapUndoState(null);
      setWindowDurationMin(nextDuration);
      setWindowStartMin(centeredStart);
      setSnapFeedback(null);
      return;
    }

    const clampedStart = Math.max(
      0,
      Math.min(windowStartMin, FULL_DAY_MINUTES - nextDuration)
    );
    const fitsDirectly = getGamesInWindow(
      activeDay.games,
      clampedStart,
      nextDuration
    );
    if (fitsDirectly.length > 0) {
      setSnapUndoState(null);
      setWindowDurationMin(nextDuration);
      setWindowStartMin(clampedStart);
      setSnapFeedback(null);
      return;
    }

    dragOriginRef.current = {
      dayKey: activeDay.dateKey,
      startMin: windowStartMin,
      durationMin: windowDurationMin,
    };
    handleDragCommit(clampedStart, nextDuration, 'forward', true);
  };

  const handleSelectPuck = (gv: LocalGameView) => {
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    const wasFullDay = windowDurationMin >= FULL_DAY_MINUTES;
    if (wasFullDay) {
      setSnapUndoState({
        dayKey: activeDay.dateKey,
        startMin: windowStartMin,
        durationMin: windowDurationMin,
      });
    } else {
      setSnapUndoState(null);
    }
    const duration = wasFullDay ? DEFAULT_WINDOW_MINUTES : windowDurationMin;
    const nextStart = centerWindowOnGame(
      gv.localMinutesFromMidnight,
      duration,
      gv.game.durationMinutes
    );
    setWindowDurationMin(duration);
    setWindowStartMin(nextStart);
    setSnapFeedback({
      message: `Locked on ${gv.localTimeLabel} (${gv.game.away.code} vs ${gv.game.home.code})`,
      kind: 'info',
    });
  };

  const handleUndoSnap = useCallback(() => {
    if (!snapUndoState) return;
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setActiveDayKey(snapUndoState.dayKey);
    setWindowStartMin(snapUndoState.startMin);
    setWindowDurationMin(snapUndoState.durationMin);
    setSnapUndoState(null);
    setSnapGhost(null);
    setSnapFeedback({
      message: 'Restored previous window.',
      kind: 'info',
    });
  }, [snapUndoState]);

  useEffect(() => {
    if (!snapUndoState) return;
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'z') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      handleUndoSnap();
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [snapUndoState, handleUndoSnap]);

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
      setSnapFeedback({
        message: `Jumped to next puck drop: ${laterSameDay.localTimeLabel} (${laterSameDay.game.away.code} vs ${laterSameDay.game.home.code})`,
        kind: 'info',
      });
      return;
    }

    const idx = days.findIndex((d) => d.dateKey === activeDay.dateKey);
    const upcomingDay = days.slice(idx + 1).find((d) => !d.isRestDay);
    const wrappedToStart = !upcomingDay;
    const nextDay = upcomingDay ?? days.find((d) => !d.isRestDay);
    if (nextDay && nextDay.games.length > 0) {
      const firstGame = nextDay.games[0];
      setSnapUndoState(previousWindow);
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
      setSnapFeedback({
        message: wrappedToStart
          ? `End of tournament reached. Wrapped to Opening Day: ${nextDay.shortLabel} at ${firstGame.localTimeLabel} (${firstGame.game.away.code} vs ${firstGame.game.home.code})`
          : `Jumped to ${nextDay.shortLabel} at ${firstGame.localTimeLabel} (${firstGame.game.away.code} vs ${firstGame.game.home.code})`,
        kind: 'info',
      });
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
    setSnapFeedback({
      message: `Jumped to ${day.shortLabel} at ${game.localTimeLabel} (${game.game.away.code} vs ${game.game.home.code})`,
      kind: 'info',
    });
  };

  const handleJumpToCountdownGame = (targetGame: TournamentGame) => {
    for (const day of days) {
      const match = day.games.find((gv) => gv.game.id === targetGame.id);
      if (!match) continue;
      isDraggingRef.current = false;
      dragOriginRef.current = null;
      setSnapUndoState({
        dayKey: activeDay.dateKey,
        startMin: windowStartMin,
        durationMin: windowDurationMin,
      });
      const isFullDay = windowDurationMin >= FULL_DAY_MINUTES;
      const targetDuration = isFullDay ? FULL_DAY_MINUTES : windowDurationMin;
      setActiveDayKey(day.dateKey);
      setWindowDurationMin(targetDuration);
      setWindowStartMin(
        isFullDay
          ? 0
          : centerWindowOnGame(
              match.localMinutesFromMidnight,
              targetDuration,
              match.game.durationMinutes
            )
      );
      setSnapFeedback({
        message: `Jumped to ${day.shortLabel} at ${match.localTimeLabel} (${match.game.away.code} vs ${match.game.home.code})`,
        kind: 'info',
      });
      return;
    }
  };

  const buildShareViewUrl = useCallback((): URL => {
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
    if (clockFormat === '24h') {
      url.searchParams.set('clock', '24');
    } else if (clockManuallySetRef.current && isDefault24hTimeZone(timeZone)) {
      url.searchParams.set('clock', '12');
    } else {
      url.searchParams.delete('clock');
    }
    return reconcileLandingPath(url, selectedNation);
  }, [
    timeZone,
    activeDay.dateKey,
    windowStartMin,
    windowDurationMin,
    theme,
    selectedNation,
    clockFormat,
  ]);

  const handleShareView = async (): Promise<'copied' | 'fallback'> => {
    const url = buildShareViewUrl();
    const shareStr = url.toString();
    try {
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch {
      // Ignore history API limitations
    }
    const result = await copyTextToClipboard(shareStr);
    if (result === 'copied') {
      showToast('Shareable window link copied.', 'success');
      return 'copied';
    }
    showToast('Link updated in address bar to copy.', 'warning');
    return 'fallback';
  };

  const handleCopyWindowSnippet = async () => {
    if (activeDay.isRestDay || orderedMatchingGames.length === 0) return;
    if (windowCopyTimerRef.current !== null) {
      window.clearTimeout(windowCopyTimerRef.current);
      windowCopyTimerRef.current = null;
    }
    const shareUrl = buildShareViewUrl().toString();
    const snippet = formatWindowSnippet({
      day: activeDay,
      games: orderedMatchingGames,
      windowStartMin,
      windowDurationMin,
      visitorTimeZone: timeZone,
      friendlyTimeZoneName: friendlyTzName,
      tzAbbr,
      clockFormat,
      shareUrl,
      highlightedNationName: selectedNationName || undefined,
    });
    const result = await copyTextToClipboard(snippet);
    setWindowCopyState(result);
    windowCopyTimerRef.current = window.setTimeout(() => {
      windowCopyTimerRef.current = null;
      setWindowCopyState('idle');
    }, 2400);

    if (result === 'copied') {
      setFallbackSnippet(null);
      showToast(
        `Watch plan copied for ${orderedMatchingGames.length} ${orderedMatchingGames.length === 1 ? 'game' : 'games'}.`,
        'success'
      );
      return;
    }

    setFallbackSnippet({
      title: `Watch plan snippet (${activeDay.shortLabel})`,
      text: snippet,
    });
    showToast(
      'Clipboard access unavailable. Copy the formatted schedule below.',
      'warning'
    );
  };

  const handleCopyGameSnippet = async (
    view: LocalGameView
  ): Promise<'copied' | 'fallback'> => {
    const shareUrl = buildShareViewUrl().toString();
    const snippet = formatGameSnippet(view, {
      visitorTimeZone: timeZone,
      clockFormat,
      shareUrl,
    });
    const { headline } = getGameMatchupDisplay(view.game);
    const result = await copyTextToClipboard(snippet);
    if (result === 'copied') {
      setFallbackSnippet(null);
      showToast(`Schedule snippet copied for ${headline}.`, 'success');
      return 'copied';
    }
    setFallbackSnippet({
      title: `Game snippet (${headline})`,
      text: snippet,
    });
    showToast(
      'Clipboard access unavailable. Copy the formatted schedule below.',
      'warning'
    );
    return 'fallback';
  };

  const handlePrintSchedule = () => {
    window.print();
  };

  const handleReminderChange = useCallback((nextMinutes: ReminderMinutes) => {
    setReminderMinutes(nextMinutes);
    try {
      window.localStorage.setItem(REMINDER_STORAGE_KEY, String(nextMinutes));
    } catch {
      // Ignore private browsing restrictions
    }
  }, []);

  const handleCloseBuilder = useCallback(() => {
    setBuilderOpen(false);
  }, []);

  const handleCloseImportHelp = useCallback(() => {
    setImportHelpOpen(false);
  }, []);

  const handleDownloadAllIcs = () => {
    if (matchingGames.length === 0) return;
    downloadMultiGameIcs(
      matchingGames.map((gv) => gv.game),
      activeDay.dateKey,
      undefined,
      { reminderMinutes }
    );
    const reminderNote =
      reminderMinutes === 0 ? 'no reminder' : `${reminderMinutes}m reminder`;
    showToast(
      `Calendar file ready for ${matchingGames.length} games (${reminderNote}). Open it to add to your calendar.`
    );
  };

  const handleDownloadNationIcs = () => {
    if (!selectedNation || nationTournamentGames.length === 0) return;
    downloadMultiGameIcs(
      nationTournamentGames,
      selectedNation.toLowerCase(),
      buildTeamIcsFilename(selectedNation, nationTournamentGames.length),
      { reminderMinutes }
    );
    const reminderNote =
      reminderMinutes === 0 ? 'no reminder' : `${reminderMinutes}m reminder`;
    showToast(
      `Calendar file ready for all ${nationTournamentGames.length} ${selectedNationName} games (${reminderNote}). Open it to add to your calendar.`
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <a href="#matching-games" className="skip-link">
          Skip to matching games
        </a>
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
              <h1 className="brand-title">2027 World Juniors</h1>
              <p className="brand-subtitle">
                Edmonton and Red Deer, Dec 26 to Jan 5
              </p>
            </div>
          </div>

          <div className="topbar-controls">
            <TimeZoneCombobox
              value={timeZone}
              detectedTimeZone={detectedTz}
              onChange={handleTimeZoneChange}
            />

            <button
              type="button"
              className="clock-btn tabular"
              data-testid="clock-toggle-btn"
              aria-label={
                clockFormat === '24h'
                  ? 'Switch to 12-hour clock'
                  : 'Switch to 24-hour clock'
              }
              aria-pressed={clockFormat === '24h'}
              onClick={handleToggleClockFormat}
            >
              {clockFormat}
            </button>

            <div
              className="nation-picker"
              data-active={selectedNation ? 'true' : 'false'}
            >
              <label className="nation-picker-field">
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
                  {NATION_GROUPS.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.teams.map((nation) => (
                        <option key={nation.code} value={nation.code}>
                          {nation.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <ChevronDown size={14} className="nation-chevron" aria-hidden="true" />
              </label>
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
          <NextPuckCountdown
            timeZone={timeZone}
            clockFormat={clockFormat}
            onJumpToGame={handleJumpToCountdownGame}
          />

          <DayStrip
            days={days}
            activeDayKey={activeDay.dateKey}
            highlightedNation={selectedNation}
            highlightedNationName={selectedNationName}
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
              timeZone={timeZone}
              tzAbbr={tzAbbr}
              clockFormat={clockFormat}
              snapMessage={snapFeedback?.message ?? null}
              snapKind={snapFeedback?.kind ?? 'info'}
              snapCounter={snapCounter}
              snapGhost={snapGhost}
              highlightedNation={selectedNation}
              nextPuckLabel={nextPuckLabel}
              nextPlayDaySummary={nextPlayDaySummary}
              canUndoSnap={snapUndoState !== null}
              onUndoSnap={handleUndoSnap}
              isAtTournamentEnd={isAtTournamentEnd}
              showEmptyRecoveryCard={!activeDay.isRestDay && matchingGames.length === 0}
              onDragChange={handleDragChange}
              onDragCommit={handleDragCommit}
              onDragCancel={handleDragCancel}
              onSelectDuration={handleSelectDuration}
              onSelectPuck={handleSelectPuck}
              onJumpNextPuck={handleJumpNextPuck}
              onShareView={handleShareView}
            />

          <section
            id="matching-games"
            className="results-section"
            aria-label="Matching games"
          >
            <div
              className="results-header"
              data-has-batch={
                matchingGames.length > 1 || nationTournamentGames.length > 0
                  ? 'true'
                  : 'false'
              }
            >
              <h2 className="results-title" data-testid="results-heading">
                {activeDay.isRestDay
                  ? nextPlayDay
                    ? `Next up: ${nextPlayDay.shortLabel}`
                    : 'No scheduled games'
                  : matchingGames.length > 0
                    ? `${matchingGames.length} game${matchingGames.length === 1 ? '' : 's'} fit${matchingGames.length === 1 ? 's' : ''} your window`
                    : 'No games fit this window'}
              </h2>
              <div className="results-cues">
                <span className="results-meta tabular">
                  {activeDay.shortLabel}, {friendlyTzName} ({tzAbbr})
                </span>
                <span className="results-reminder-note" data-testid="reminder-cue">
                  {formatReminderCue(reminderMinutes)}
                </span>
              </div>

              <div className="results-actions">
                <label className="reminder-picker">
                  <Bell size={13} className="reminder-picker-icon" aria-hidden="true" />
                  <span className="reminder-picker-label">Reminder</span>
                  <select
                    className="reminder-select tabular"
                    data-testid="reminder-select"
                    aria-label="Calendar reminder lead time"
                    value={String(reminderMinutes)}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      if (isValidReminderMinutes(parsed)) {
                        handleReminderChange(parsed);
                      }
                    }}
                  >
                    {REMINDER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={13}
                    className="reminder-picker-chevron"
                    aria-hidden="true"
                  />
                </label>

                <button
                  type="button"
                  className="ghost-action-btn calendar-builder-btn"
                  data-testid="open-calendar-builder-btn"
                  onClick={() => {
                    setImportHelpOpen(false);
                    setBuilderOpen(true);
                  }}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span className="action-label-full">Custom calendar</span>
                  <span className="action-label-compact">Custom</span>
                </button>

                <button
                  ref={importHelpBtnRef}
                  type="button"
                  className="ghost-action-btn import-help-btn"
                  data-testid="import-help-btn"
                  aria-expanded={importHelpOpen}
                  aria-controls={importHelpOpen ? 'calendar-import-help' : undefined}
                  onClick={() => setImportHelpOpen((prev) => !prev)}
                >
                  <HelpCircle size={14} aria-hidden="true" />
                  <span className="action-label-full">Import help</span>
                  <span className="action-label-compact">Help</span>
                </button>

                {!activeDay.isRestDay && orderedMatchingGames.length > 0 && (
                  <button
                    type="button"
                    className="ghost-action-btn copy-window-btn"
                    data-testid="copy-window-btn"
                    data-copy-state={windowCopyState}
                    aria-label="Copy formatted watch plan snippet for active window"
                    onClick={handleCopyWindowSnippet}
                  >
                    {windowCopyState === 'copied' ? (
                      <>
                        <Check size={14} aria-hidden="true" />
                        <span className="action-label-full">Plan copied</span>
                        <span className="action-label-compact">Copied</span>
                      </>
                    ) : windowCopyState === 'fallback' ? (
                      <>
                        <Copy size={14} aria-hidden="true" />
                        <span className="action-label-full">Copy below</span>
                        <span className="action-label-compact">Below</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} aria-hidden="true" />
                        <span className="action-label-full">Copy window</span>
                        <span className="action-label-compact">Copy</span>
                      </>
                    )}
                  </button>
                )}
                {nationTournamentGames.length > 0 && (
                  <button
                    type="button"
                    className="ghost-action-btn nation-ics-btn"
                    data-testid="nation-ics-btn"
                    onClick={handleDownloadNationIcs}
                  >
                    <CalendarPlus size={14} aria-hidden="true" />
                    <span>
                      Add all {nationTournamentGames.length} {selectedNationName} games (.ics)
                    </span>
                  </button>
                )}
                {matchingGames.length > 1 && (
                  <button
                    type="button"
                    className="ghost-action-btn batch-ics-btn"
                    data-testid="batch-ics-btn"
                    onClick={handleDownloadAllIcs}
                  >
                    <CalendarPlus size={14} aria-hidden="true" />
                    <span>Add all {matchingGames.length} games (.ics)</span>
                  </button>
                )}
                <button
                  type="button"
                  className="ghost-action-btn print-schedule-btn"
                  data-testid="print-schedule-btn"
                  aria-label={
                    selectedNation
                      ? `Print ${selectedNationName} schedule (${nationTournamentGames.length} games)`
                      : 'Print full 29-game tournament schedule'
                  }
                  onClick={handlePrintSchedule}
                >
                  <Printer size={14} aria-hidden="true" />
                  <span className="action-label-full">
                    {selectedNation
                      ? `Print ${selectedNationName} schedule`
                      : 'Print schedule'}
                  </span>
                  <span className="action-label-compact">Print</span>
                </button>
              </div>
            </div>

            <AnimatePresence>
              {importHelpOpen && (
                <CalendarImportHelpPanel
                  onClose={handleCloseImportHelp}
                  restoreFocusTo={importHelpBtnRef.current}
                />
              )}
            </AnimatePresence>

            {fallbackSnippet && (
              <div
                className="snippet-fallback-panel"
                data-testid="snippet-fallback-panel"
                role="region"
                aria-labelledby="snippet-fallback-title"
              >
                <div className="snippet-fallback-header">
                  <span id="snippet-fallback-title" className="snippet-fallback-title">
                    {fallbackSnippet.title}
                  </span>
                  <div className="snippet-fallback-controls">
                    <button
                      type="button"
                      className="ghost-action-btn snippet-fallback-select-btn"
                      data-testid="snippet-fallback-select-btn"
                      onClick={() => {
                        fallbackTextareaRef.current?.focus();
                        fallbackTextareaRef.current?.select();
                      }}
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      className="help-close-btn"
                      data-testid="snippet-fallback-close-btn"
                      aria-label="Close manual copy panel"
                      onClick={() => setFallbackSnippet(null)}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <textarea
                  ref={fallbackTextareaRef}
                  className="snippet-fallback-textarea"
                  data-testid="snippet-fallback-textarea"
                  aria-label="Formatted schedule snippet"
                  readOnly
                  rows={Math.min(14, Math.max(5, fallbackSnippet.text.split('\n').length))}
                  value={fallbackSnippet.text}
                />
              </div>
            )}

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
                {orderedMatchingGames.length > 0 ? (
                  orderedMatchingGames.map((gv, idx) => (
                    <GameCard
                      key={gv.game.id}
                      view={gv}
                      index={idx}
                      visitorTimeZone={timeZone}
                      clockFormat={clockFormat}
                      reminderMinutes={reminderMinutes}
                      isHighlighted={
                        Boolean(selectedNation) &&
                        (gv.game.away.code === selectedNation ||
                          gv.game.home.code === selectedNation)
                      }
                      onCalendarConfirmed={showToast}
                      onCopyGameSnippet={handleCopyGameSnippet}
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
                          ? nextPlayDay
                            ? `Play resumes ${nextPlayDay.shortLabel}`
                            : 'No scheduled puck drops'
                          : 'Ice is quiet during this slot'}
                      </h3>
                      <p>
                        {activeDay.isRestDay
                          ? nextPlayDay
                            ? `${nextPlayDay.games.length} ${nextPlayDay.games.length === 1 ? 'game' : 'games'} scheduled starting at ${nextPlayDay.games[0].localTimeLabel} (${tzAbbr}).`
                            : `No games are scheduled on ${activeDay.longLabel}.`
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

          <SubscribeFeeds
            selectedNation={selectedNation}
            nationGroups={NATION_GROUPS}
            onNotify={showToast}
            focusOnMount={initialParams.landingKind === 'calendar'}
          />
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

        <PrintScheduleSheet
          days={days}
          timeZone={timeZone}
          friendlyTzName={friendlyTzName}
          tzAbbr={tzAbbr}
          clockFormat={clockFormat}
          selectedNation={selectedNation}
          selectedNationName={selectedNationName}
        />

        <AnimatePresence>
          {builderOpen && (
            <CalendarBuilderModal
              nationGroups={NATION_GROUPS}
              initialNation={selectedNation}
              reminderMinutes={reminderMinutes}
              onChangeReminder={handleReminderChange}
              onClose={handleCloseBuilder}
              onCalendarConfirmed={showToast}
            />
          )}
        </AnimatePresence>

        <div className="toast-portal">
          <AnimatePresence>
            {toast && (
              <motion.div
                key="active-toast"
                className="toast-banner"
                data-testid="calendar-toast"
                data-tone={toast.tone}
                role={toast.tone === 'warning' ? 'alert' : 'status'}
                aria-live={toast.tone === 'warning' ? 'assertive' : 'polite'}
                onMouseEnter={() => {
                  toastHoveredRef.current = true;
                  syncToastPaused();
                }}
                onMouseLeave={() => {
                  toastHoveredRef.current = false;
                  syncToastPaused();
                }}
                onFocus={() => {
                  toastFocusedRef.current = true;
                  syncToastPaused();
                }}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    toastFocusedRef.current = false;
                    syncToastPaused();
                  }
                }}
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

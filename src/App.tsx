import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  Moon,
  Printer,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import { GAMES, TOURNAMENT_META, type TournamentGame } from './data/schedule';
import {
  buildTeamIcsFilename,
  DEFAULT_REMINDER_MINUTES,
  REMINDER_OPTIONS,
  downloadMultiGameIcs,
  isValidReminderMinutes,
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
  findNationGame,
  formatFriendlyTimeZone,
  getGamesInWindow,
  getTimeZoneAbbreviation,
  isDefault24hTimeZone,
  isNationGame,
  isValidTimeZone,
  resolveMagneticSnap,
  type ClockFormat,
  type LocalGameView,
  type LocalTournamentDay,
  type SnapDirection,
} from './lib/time';
import { DayStrip } from './components/DayStrip';
import { RinkTimeline, type SnapGhostState } from './components/RinkTimeline';
import { ActionMenu, type ActionMenuItem } from './components/ActionMenu';
import { GameCard } from './components/GameCard';
import { PrintScheduleSheet } from './components/PrintScheduleSheet';
import { ExportFeedsModal, type ExportFeedsEntry } from './components/ExportFeedsModal';
import {
  PICKS_LANDING_PATH,
  reconcileLandingPath,
  resolveLandingRoute,
  type LandingRoute,
} from './lib/landingRoutes';
import { TimeZoneCombobox } from './components/TimeZoneCombobox';
import { NextPuckCountdown } from './components/NextPuckCountdown';

type ThemeMode = 'dark' | 'light';
type ToastTone = 'success' | 'warning';
type SnapFeedbackKind = 'snap' | 'info';

interface ToastState {
  message: string;
  tone: ToastTone;
  /** Set for calendar files: offers `Import steps`, and names the control to return focus to. */
  fileOrigin?: Element | null;
  /** Phones only: the screen edge away from the control just used, so its row stays in view. */
  edge: 'top' | 'bottom';
}

interface SnapFeedbackState {
  message: string;
  kind: SnapFeedbackKind;
}

interface SnapUndoState {
  dayKey: string;
  startMin: number;
  durationMin: number;
  /** Highlight to restore too, set only when changing the highlight caused the jump. */
  nation?: string;
}

const FULL_DAY_MINUTES = 1440;
const DEFAULT_WINDOW_MINUTES = 240;
const TZ_STORAGE_KEY = 'rink-window-tz';
const CLOCK_STORAGE_KEY = 'rink-window-clock';
const REMINDER_STORAGE_KEY = 'rink-window-reminder';
const TOAST_DWELL_MS = 4500;
/** Long enough to read the message and reach its `Import steps` link by keyboard. */
const FILE_TOAST_DWELL_MS = 15000;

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

/** The game a day opens on: the highlighted team's when it plays that day, else the first. */
function getLeadGame(day: LocalTournamentDay, nationCode: string): LocalGameView | undefined {
  return day.games.find((gv) => isNationGame(gv, nationCode)) ?? day.games[0];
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
  // The /calendar landing page opens straight on the live feed.
  const [exportFeedsEntry, setExportFeedsEntry] = useState<ExportFeedsEntry | null>(
    initialParams.landingKind === 'calendar' ? 'feed' : null
  );
  const toolsBtnRef = useRef<HTMLButtonElement | null>(null);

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

  const initialView = useMemo((): { day: LocalTournamentDay; game?: LocalGameView } => {
    const requested = days.find((d) => d.dateKey === initialParams.day);
    if (requested) return { day: requested, game: getLeadGame(requested, initialParams.team) };
    const openingDay = days.find((d) => !d.isRestDay) ?? days[0];
    // A team link or landing page that names no day opens on that team's first game.
    if (
      initialParams.team &&
      initialParams.rawDay === null &&
      !openingDay.games.some((gv) => isNationGame(gv, initialParams.team))
    ) {
      const first = findNationGame(days, openingDay.dateKey, initialParams.team);
      if (first) return first;
    }
    return { day: openingDay, game: getLeadGame(openingDay, initialParams.team) };
  }, [days, initialParams.day, initialParams.rawDay, initialParams.team]);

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

  const [activeDayKey, setActiveDayKey] = useState<string>(initialView.day.dateKey);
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
    if (initialView.game) {
      return centerWindowOnGame(
        initialView.game.localMinutesFromMidnight,
        initialDurationMin,
        initialView.game.game.durationMinutes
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
  /** Where the last click landed: Safari does not focus a clicked button. */
  const lastClickYRef = useRef<number>(0);
  const [fallbackSnippet, setFallbackSnippet] = useState<{ title: string; text: string } | null>(null);
  const fallbackTextareaRef = useRef<HTMLTextAreaElement | null>(null);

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
      if (isNationGame(gv, selectedNation)) {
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
    return nextPlayDay.shortLabel;
  }, [nextPlayDay]);

  const nextPlayDaySummary = useMemo(() => {
    if (!nextPlayDay) return undefined;
    const count = nextPlayDay.games.length;
    return `${count} ${count === 1 ? 'game' : 'games'}, first puck drop ${nextPlayDay.games[0].localTimeLabel} ${tzAbbr}`;
  }, [nextPlayDay, tzAbbr]);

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
      activeDay.games.some((gv) => isNationGame(gv, selectedNation)),
    [activeDay.games, selectedNation]
  );

  const showNationOffdayCue =
    Boolean(selectedNation) &&
    !activeDay.isRestDay &&
    !isAllTbdDay &&
    !hasNationOnActiveDay;

  const nextNationTarget = useMemo(
    () => (selectedNation ? findNationGame(days, activeDay.dateKey, selectedNation) : null),
    [days, activeDay.dateKey, selectedNation]
  );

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

  useEffect(() => {
    const rememberClick = (e: MouseEvent) => {
      lastClickYRef.current = e.clientY;
    };
    window.addEventListener('click', rememberClick, true);
    return () => window.removeEventListener('click', rememberClick, true);
  }, []);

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

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'success', fileOrigin?: Element | null) => {
      toastHoveredRef.current = false;
      toastFocusedRef.current = false;
      setToastPaused(false);
      const focused = document.activeElement;
      const usedAtY =
        focused && focused !== document.body
          ? focused.getBoundingClientRect().bottom
          : lastClickYRef.current;
      const edge = usedAtY > window.innerHeight / 2 ? 'top' : 'bottom';
      setToast({ message, tone, fileOrigin, edge });
    },
    []
  );

  const showFileToast = (message: string) =>
    showToast(message, 'success', document.activeElement);

  const handleOpenImportSteps = () => {
    // The toast goes away, so the dialog hands focus back to the control that made the file,
    // or to the tools menu when that game's row has left the page.
    const origin = toast?.fileOrigin;
    const returnTarget =
      origin instanceof HTMLElement && origin.isConnected ? origin : toolsBtnRef.current;
    returnTarget?.focus({ preventScroll: true });
    dismissToast();
    setExportFeedsEntry('help');
  };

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
    }, toast.fileOrigin === undefined ? TOAST_DWELL_MS : FILE_TOAST_DWELL_MS);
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
          'That link has an unknown timezone. Showing your local time.',
          'warning'
        );
      } else if (only === 'date') {
        showToast(
          'That link has a date outside the tournament. Showing opening day.',
          'warning'
        );
      } else if (only === 'team') {
        showToast(
          'That link has an unknown team. Showing all teams.',
          'warning'
        );
      } else if (only === 'start time') {
        showToast(
          'That link has an invalid start time. Showing the first game.',
          'warning'
        );
      } else if (only === 'window length') {
        showToast(
          'That link has an invalid window length. Showing 4 hours.',
          'warning'
        );
      } else {
        showToast(
          'That link has an unknown clock format. Showing your usual one.',
          'warning'
        );
      }
      return;
    }

    showToast(
      `Part of that link didn't work (${formatInvalidParamList(invalidLabels)}). Showing the default schedule.`,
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
    const leadGame = targetDay && getLeadGame(targetDay, selectedNation);
    if (targetDay && leadGame) {
      const fitsExisting = getGamesInWindow(
        targetDay.games,
        windowStartMin,
        windowDurationMin
      );
      if (fitsExisting.length === 0) {
        const nextStart = centerWindowOnGame(
          leadGame.localMinutesFromMidnight,
          windowDurationMin,
          leadGame.game.durationMinutes
        );
        setWindowStartMin(nextStart);
        setSnapFeedback({
          message: `Showing ${leadGame.localTimeLabel} (${leadGame.game.away.code} vs ${leadGame.game.home.code})`,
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
    const leadGame = getLeadGame(chosenDay, selectedNation);
    if (leadGame) {
      setWindowStartMin(
        centerWindowOnGame(
          leadGame.localMinutesFromMidnight,
          windowDurationMin,
          leadGame.game.durationMinutes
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
      message: `Showing ${gv.localTimeLabel} (${gv.game.away.code} vs ${gv.game.home.code})`,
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
    if (snapUndoState.nation !== undefined) setSelectedNation(snapUndoState.nation);
    setSnapUndoState(null);
    setSnapGhost(null);
    setSnapFeedback({
      message:
        snapUndoState.nation === undefined
          ? 'Restored previous window.'
          : `Restored previous ${snapUndoState.dayKey === activeDay.dateKey ? 'window' : 'day'} and highlight.`,
      kind: 'info',
    });
  }, [snapUndoState, activeDay.dateKey]);

  useEffect(() => {
    if (!snapUndoState) return;
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'z') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      // Selects stay out of this list: focus is on the team picker right after its jump, and no
      // option in the app starts with Z.
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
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
          ? `Back to opening day: ${nextDay.shortLabel} at ${firstGame.localTimeLabel} (${firstGame.game.away.code} vs ${firstGame.game.home.code})`
          : `Jumped to ${nextDay.shortLabel} at ${firstGame.localTimeLabel} (${firstGame.game.away.code} vs ${firstGame.game.home.code})`,
        kind: 'info',
      });
    }
  };

  /** Shows a game on any day, keeping the window length, and offers Undo back to this view. */
  const jumpToGame = (
    day: LocalTournamentDay,
    gv: LocalGameView,
    message: string,
    previousNation?: string
  ) => {
    isDraggingRef.current = false;
    dragOriginRef.current = null;
    setSnapUndoState({
      dayKey: activeDay.dateKey,
      startMin: windowStartMin,
      durationMin: windowDurationMin,
      nation: previousNation,
    });
    setActiveDayKey(day.dateKey);
    setWindowStartMin(
      centerWindowOnGame(gv.localMinutesFromMidnight, windowDurationMin, gv.game.durationMinutes)
    );
    setSnapFeedback({ message, kind: 'info' });
  };

  const jumpToNationGame = (
    { day, game, isEarlier }: NonNullable<ReturnType<typeof findNationGame>>,
    nationCode: string,
    previousNation?: string
  ) => {
    const name = PARTICIPATING_NATIONS.find((n) => n.code === nationCode)?.name ?? nationCode;
    jumpToGame(
      day,
      game,
      `Jumped ${isEarlier ? 'back to the last' : 'to the next'} ${name} game: ${day.shortLabel} at ${game.localTimeLabel} (${game.game.away.code} vs ${game.game.home.code})`,
      previousNation
    );
  };

  const handleSelectNation = (nationCode: string) => {
    isDraggingRef.current = false;
    const gameToday = activeDay.games.find((gv) => isNationGame(gv, nationCode));
    const target =
      nationCode && !gameToday ? findNationGame(days, activeDay.dateKey, nationCode) : null;
    if (gameToday && !matchingGames.includes(gameToday)) {
      jumpToGame(
        activeDay,
        gameToday,
        `Showing ${gameToday.localTimeLabel} (${gameToday.game.away.code} vs ${gameToday.game.home.code})`,
        selectedNation
      );
    } else if (target) {
      jumpToNationGame(target, nationCode, selectedNation);
    } else {
      // A pending Undo may still bring the day back, but must not revert this newer choice.
      setSnapUndoState((prev) => prev && { ...prev, nation: undefined });
    }
    setSelectedNation(nationCode);
  };

  const handleJumpToCountdownGame = (targetGame: TournamentGame) => {
    if (matchingGames.some((gv) => gv.game.id === targetGame.id)) {
      // Already listed: bring its card into view and leave the visitor's window alone.
      document.getElementById(`game-${targetGame.id}`)?.focus();
      return;
    }
    for (const day of days) {
      const match = day.games.find((gv) => gv.game.id === targetGame.id);
      if (!match) continue;
      jumpToGame(
        day,
        match,
        `Jumped to ${day.shortLabel} at ${match.localTimeLabel} (${match.game.away.code} vs ${match.game.home.code})`
      );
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
    // A shared window opens on the schedule, not on the /calendar feed dialog.
    if (resolveLandingRoute(url.pathname)?.kind === 'calendar') url.pathname = '/';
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

  const handleCopyLink = async (): Promise<'copied' | 'fallback'> => {
    const url = buildShareViewUrl();
    const shareStr = url.toString();
    try {
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch {
      // Ignore history API limitations
    }
    const result = await copyTextToClipboard(shareStr);
    if (result === 'copied') {
      setFallbackSnippet(null);
      showToast('Shareable window link copied.', 'success');
      return 'copied';
    }
    setFallbackSnippet({ title: `Window link (${activeDay.shortLabel})`, text: shareStr });
    showToast('Copying was blocked. Copy the link below.', 'warning');
    return 'fallback';
  };

  const handleCopyTextPlan = async (): Promise<'copied' | 'fallback'> => {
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
    if (result === 'copied') {
      setFallbackSnippet(null);
      showToast(
        `Watch plan copied for ${orderedMatchingGames.length} ${orderedMatchingGames.length === 1 ? 'game' : 'games'}.`,
        'success'
      );
      return 'copied';
    }

    setFallbackSnippet({
      title: `Watch plan (${activeDay.shortLabel})`,
      text: snippet,
    });
    showToast(
      'Copying was blocked. Copy the text below.',
      'warning'
    );
    return 'fallback';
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
      showToast(`Copied ${headline}.`, 'success');
      return 'copied';
    }
    setFallbackSnippet({
      title: `Game details (${headline})`,
      text: snippet,
    });
    showToast(
      'Copying was blocked. Copy the text below.',
      'warning'
    );
    return 'fallback';
  };

  const handleReminderChange = useCallback((nextMinutes: ReminderMinutes) => {
    setReminderMinutes(nextMinutes);
    try {
      window.localStorage.setItem(REMINDER_STORAGE_KEY, String(nextMinutes));
    } catch {
      // Ignore private browsing restrictions
    }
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
      reminderMinutes === 0 ? 'no reminder' : `${reminderMinutes} min reminder`;
    showFileToast(
      `Calendar file ready for ${matchingGames.length} games (${reminderNote}). Open it to finish.`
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
      reminderMinutes === 0 ? 'no reminder' : `${reminderMinutes} min reminder`;
    showFileToast(
      `Calendar file ready for all ${nationTournamentGames.length} ${selectedNationName} games (${reminderNote}). Open it to finish.`
    );
  };

  // At most one batch button: the highlighted team's whole schedule while the list shows that
  // team, otherwise every game that fits.
  const batchAction = matchingGames.some((gv) => isNationGame(gv, selectedNation))
    ? {
        label: `Add all ${nationTournamentGames.length} ${selectedNationName} games`,
        onClick: handleDownloadNationIcs,
      }
    : matchingGames.length > 1
      ? { label: `Add all ${matchingGames.length} games`, onClick: handleDownloadAllIcs }
      : null;

  const toolItems: ActionMenuItem[] = [
    {
      id: 'export',
      label: 'Export & Feeds',
      icon: CalendarPlus,
      testId: 'export-feeds-btn',
      onSelect: () => setExportFeedsEntry('download'),
    },
    {
      id: 'print',
      label: 'Print schedule',
      icon: Printer,
      hint: selectedNation
        ? `${nationTournamentGames.length} ${selectedNationName} games`
        : `All ${GAMES.length} games`,
      testId: 'print-schedule-btn',
      onSelect: () => window.print(),
    },
    {
      id: 'reminder',
      label: 'Reminder lead time',
      icon: Bell,
      hint: REMINDER_OPTIONS.find((opt) => opt.value === reminderMinutes)?.label,
      testId: 'reminder-tool',
      onSelect: () => setExportFeedsEntry('reminder'),
    },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <a href="#matching-games" className="skip-link">
          Skip to matching games
        </a>
        <header className="topbar">
          <div className="brand-lockup">
            <svg className="brand-mark" viewBox="3 11 58 42" fill="none" aria-hidden="true">
              <rect
                x="5"
                y="13"
                width="54"
                height="38"
                rx="15"
                stroke="var(--border-ink)"
                strokeWidth="4"
              />
              <line x1="21" y1="15" x2="21" y2="49" stroke="var(--accent-cobalt)" strokeWidth="3" />
              <line x1="43" y1="15" x2="43" y2="49" stroke="var(--accent-cobalt)" strokeWidth="3" />
              <line x1="32" y1="15" x2="32" y2="49" stroke="var(--accent-signal)" strokeWidth="4" />
              <circle cx="32" cy="32" r="6.5" fill="var(--accent-signal)" />
            </svg>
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
                  onChange={(e) => handleSelectNation(e.target.value)}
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
                  onClick={() => handleSelectNation('')}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>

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
              {(['12h', '24h'] as const).map((format) => (
                <span
                  key={format}
                  className="clock-option"
                  data-selected={clockFormat === format ? 'true' : undefined}
                >
                  {format}
                </span>
              ))}
            </button>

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
                <Sun size={20} aria-hidden="true" />
              ) : (
                <Moon size={20} aria-hidden="true" />
              )}
            </button>

            <a
              className="picks-link"
              href={PICKS_LANDING_PATH}
              aria-label="Make picks for the tournament"
              data-testid="picks-link"
            >
              <Trophy size={18} aria-hidden="true" />
              <span>
                <span className="picks-link-verb">Make </span>picks
              </span>
            </a>
          </div>
        </header>

        <main className="app-main">
          <div className="schedule-nav">
            <NextPuckCountdown
              timeZone={timeZone}
              clockFormat={clockFormat}
              gamesInWindow={matchingGames}
              onJumpToGame={handleJumpToCountdownGame}
            />

            <DayStrip
              days={days}
              activeDayKey={activeDay.dateKey}
              highlightedNation={selectedNation}
              highlightedNationName={selectedNationName}
              onSelectDay={handleSelectDay}
            />
          </div>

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
              onCopyLink={handleCopyLink}
              onCopyPlan={handleCopyTextPlan}
            />

          <section
            id="matching-games"
            className="results-section"
            aria-label="Matching games"
          >
            <div className="results-header">
              <h2 className="results-title" data-testid="results-heading">
                {activeDay.isRestDay
                  ? nextPlayDay
                    ? `Next up: ${nextPlayDay.shortLabel}`
                    : 'No scheduled games'
                  : matchingGames.length > 0
                    ? `${matchingGames.length} game${matchingGames.length === 1 ? '' : 's'} fit${matchingGames.length === 1 ? 's' : ''} your window`
                    : 'No games fit this window'}
              </h2>
              <p className="results-meta tabular" data-rest-day={activeDay.isRestDay || undefined}>
                {activeDay.isRestDay
                  ? nextPlayDaySummary
                  : `${activeDay.shortLabel}, ${friendlyTzName} (${tzAbbr})`}
              </p>

              {batchAction && (
                <button
                  type="button"
                  className="ghost-action-btn batch-ics-btn"
                  data-testid="batch-ics-btn"
                  onClick={batchAction.onClick}
                >
                  <CalendarPlus size={15} aria-hidden="true" />
                  <span>{batchAction.label}</span>
                </button>
              )}

              <ActionMenu
                name="Tools & export"
                items={toolItems}
                className="tools-btn"
                align="end"
                testId="tools-menu-btn"
                triggerRef={toolsBtnRef}
              >
                <span>Tools &amp; export</span>
                <ChevronDown size={14} aria-hidden="true" />
              </ActionMenu>
            </div>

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
                  aria-labelledby="snippet-fallback-title"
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
                    onClick={() => jumpToNationGame(nextNationTarget, selectedNation)}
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
                      onFileReady={showFileToast}
                      onWebCalendarOpened={showToast}
                      onCopyGameSnippet={handleCopyGameSnippet}
                    />
                  ))
                ) : activeDay.isRestDay ? null : (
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
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </section>
          </div>
        </main>

        <footer className="site-footer">
          <span>
            {TOURNAMENT_META.sourceAttribution} No scores, no spoilers.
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
          {exportFeedsEntry && (
            <ExportFeedsModal
              entry={exportFeedsEntry}
              nationGroups={NATION_GROUPS}
              highlightedNation={selectedNation}
              reminderMinutes={reminderMinutes}
              onChangeReminder={handleReminderChange}
              onClose={() => setExportFeedsEntry(null)}
              fallbackFocusRef={toolsBtnRef}
            />
          )}
        </AnimatePresence>

        <div className="toast-portal" data-edge={toast?.edge}>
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
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              >
                {toast.tone === 'warning' ? (
                  <AlertTriangle size={17} className="toast-icon" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={17} className="toast-icon" aria-hidden="true" />
                )}
                <span className="toast-message">{toast.message}</span>
                {toast.fileOrigin !== undefined && (
                  <button
                    type="button"
                    className="toast-action-btn"
                    data-testid="toast-import-steps"
                    onClick={handleOpenImportSteps}
                  >
                    Import steps
                  </button>
                )}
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

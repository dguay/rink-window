import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { CheckCircle2, ChevronDown, Globe, Moon, Sun } from 'lucide-react';
import { GAMES, TOURNAMENT_META } from './data/schedule';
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
  type LocalGameView,
  type SnapDirection,
} from './lib/time';
import { DayStrip } from './components/DayStrip';
import { RinkTimeline, type SnapGhostState } from './components/RinkTimeline';
import { GameCard } from './components/GameCard';

type ThemeMode = 'dark' | 'light';

function readInitialParams() {
  if (typeof window === 'undefined') {
    return { tz: null, day: null, theme: null as ThemeMode | null, start: null, duration: null };
  }
  const params = new URLSearchParams(window.location.search);
  const tzParam = params.get('tz');
  const dayParam = params.get('day');
  const themeParam = params.get('theme');
  const startParam = params.get('start');
  const durParam = params.get('duration');
  const theme: ThemeMode | null =
    themeParam === 'light' || themeParam === 'dark' ? themeParam : null;

  return {
    tz: tzParam && isValidTimeZone(tzParam) ? tzParam : null,
    day: dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null,
    theme,
    start: startParam !== null && !Number.isNaN(Number(startParam)) ? Number(startParam) : null,
    duration: durParam !== null && !Number.isNaN(Number(durParam)) ? Number(durParam) : null,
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
    () => initialParams.tz ?? detectedTz
  );

  const { days } = useMemo(
    () => buildLocalTournamentDays(timeZone),
    [timeZone]
  );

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
      initialParams.duration <= 1440
    ) {
      return initialParams.duration;
    }
    return 240;
  }, [initialParams.duration]);

  const [activeDayKey, setActiveDayKey] = useState<string>(defaultDayKey);
  const [windowDurationMin, setWindowDurationMin] = useState<number>(initialDurationMin);

  const [windowStartMin, setWindowStartMin] = useState<number>(() => {
    if (initialDurationMin >= 1440) {
      return 0;
    }
    if (
      initialParams.start !== null &&
      initialParams.start >= 0
    ) {
      return Math.min(initialParams.start, 1440 - initialDurationMin);
    }
    const day = days.find((d) => d.dateKey === defaultDayKey) ?? days[0];
    if (day.games.length > 0) {
      return centerWindowOnGame(
        day.games[0].localMinutesFromMidnight,
        initialDurationMin,
        day.games[0].game.durationMinutes
      );
    }
    return Math.min(12 * 60, 1440 - initialDurationMin);
  });

  const [snapMessage, setSnapMessage] = useState<string>('');
  const [snapCounter, setSnapCounter] = useState<number>(0);
  const [snapGhost, setSnapGhost] = useState<SnapGhostState | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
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

  const timezoneOptions = useMemo(() => {
    const list: { id: string; label: string }[] = [...CURATED_TIMEZONES];
    if (!list.some((item) => item.id === detectedTz)) {
      list.unshift({
        id: detectedTz,
        label: `Local (${formatFriendlyTimeZone(detectedTz)})`,
      });
    }
    if (!list.some((item) => item.id === timeZone)) {
      list.unshift({ id: timeZone, label: formatFriendlyTimeZone(timeZone) });
    }
    return list;
  }, [detectedTz, timeZone]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  const handleSelectDay = (dateKey: string) => {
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
    setWindowStartMin(nextStart);
    setWindowDurationMin(nextDuration);
    setSnapMessage('');
  };

  const handleDragCommit = (
    finalStart: number,
    finalDuration: number,
    direction: SnapDirection = 'forward'
  ) => {
    const snap = resolveMagneticSnap(
      days,
      activeDay.dateKey,
      finalStart,
      finalDuration,
      direction
    );

    if (snap.snapped) {
      const nextCounter = snapCounter + 1;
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

    setWindowStartMin(finalStart);
    setWindowDurationMin(finalDuration);
    setSnapMessage('');
  };

  const handleSelectDuration = (nextDuration: number) => {
    const clampedStart =
      nextDuration >= 1440
        ? 0
        : Math.min(windowStartMin, 1440 - nextDuration);
    handleDragCommit(clampedStart, nextDuration);
  };

  const handleSelectPuck = (gv: LocalGameView) => {
    const duration = windowDurationMin >= 1440 ? 240 : windowDurationMin;
    const nextStart = centerWindowOnGame(gv.localMinutesFromMidnight, duration);
    setWindowDurationMin(duration);
    setWindowStartMin(nextStart);
    setSnapCounter((c) => c + 1);
    setSnapMessage(
      `Locked on ${gv.localTimeLabel} (${gv.game.away.code} vs ${gv.game.home.code})`
    );
  };

  const handleJumpNextPuck = () => {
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
    const targetDuration = windowDurationMin >= 1440 ? 240 : windowDurationMin;

    if (laterSameDay) {
      const nextStart = centerWindowOnGame(
        laterSameDay.localMinutesFromMidnight,
        targetDuration,
        laterSameDay.game.durationMinutes
      );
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
    const nextDay =
      days.slice(idx + 1).find((d) => !d.isRestDay) ??
      days.find((d) => !d.isRestDay);
    if (nextDay && nextDay.games.length > 0) {
      const firstGame = nextDay.games[0];
      setSnapCounter((c) => c + 1);
      setActiveDayKey(nextDay.dateKey);
      setWindowDurationMin(targetDuration);
      setWindowStartMin(
        centerWindowOnGame(firstGame.localMinutesFromMidnight, targetDuration)
      );
      setSnapMessage(
        `Jumped to ${nextDay.shortLabel} at ${firstGame.localTimeLabel} (${firstGame.game.away.code} vs ${firstGame.game.home.code})`
      );
    }
  };

  const handleShareView = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('tz', timeZone);
    url.searchParams.set('day', activeDay.dateKey);
    url.searchParams.set('start', String(windowStartMin));
    url.searchParams.set('duration', String(windowDurationMin));
    url.searchParams.set('theme', theme);
    const shareStr = url.toString();
    try {
      window.history.replaceState(null, '', url.pathname + url.search);
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        void navigator.clipboard.writeText(shareStr);
      }
    } catch {
      // Ignore clipboard permission limitations
    }
    showToast('Shareable window link copied');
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
            <label className="tz-picker" aria-label="Local timezone">
              <Globe size={15} className="tz-globe" aria-hidden="true" />
              <select
                className="tz-select"
                data-testid="timezone-select"
                value={timeZone}
                onChange={(e) => handleTimeZoneChange(e.target.value)}
              >
                {timezoneOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="tz-chevron" aria-hidden="true" />
            </label>

            <button
              type="button"
              className="theme-btn"
              data-testid="theme-toggle"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? (
                <>
                  <Sun size={15} aria-hidden="true" />
                  <span>Light frost</span>
                </>
              ) : (
                <>
                  <Moon size={15} aria-hidden="true" />
                  <span>Dark ink</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <DayStrip
            days={days}
            activeDayKey={activeDay.dateKey}
            onSelectDay={handleSelectDay}
          />

          <RinkTimeline
            activeDay={activeDay}
            windowStartMin={windowStartMin}
            windowDurationMin={windowDurationMin}
            tzAbbr={tzAbbr}
            snapMessage={snapMessage}
            snapCounter={snapCounter}
            snapGhost={snapGhost}
            onDragChange={handleDragChange}
            onDragCommit={handleDragCommit}
            onSelectDuration={handleSelectDuration}
            onSelectPuck={handleSelectPuck}
            onJumpNextPuck={handleJumpNextPuck}
            onShareView={handleShareView}
          />

          <section className="results-section" aria-label="Matching games">
            <div className="results-header">
              <h2 className="results-title" data-testid="results-heading">
                {matchingGames.length > 0
                  ? `${matchingGames.length} game${matchingGames.length === 1 ? '' : 's'} fit${matchingGames.length === 1 ? 's' : ''} your window`
                  : 'No games fit this window'}
              </h2>
              <p className="results-meta tabular">
                {activeDay.shortLabel}, {friendlyTzName} ({tzAbbr})
              </p>
            </div>

            <div className="games-list" data-testid="games-list">
              <AnimatePresence mode="popLayout" initial={false}>
                {matchingGames.length > 0 ? (
                  matchingGames.map((gv, idx) => (
                    <GameCard
                      key={gv.game.id}
                      view={gv}
                      index={idx}
                      visitorTimeZone={timeZone}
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
                      <h3>Ice is quiet during this slot</h3>
                      <p>
                        {activeDay.isRestDay
                          ? `${activeDay.longLabel} is a tournament rest day with no scheduled puck drops.`
                          : 'Release the window to snap to the next puck drop, or jump straight ahead.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="cal-btn cal-btn-primary"
                      onClick={handleJumpNextPuck}
                    >
                      Jump to next puck drop
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </section>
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
            {toastMessage && (
              <motion.div
                key={toastMessage}
                className="toast-banner"
                data-testid="calendar-toast"
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              >
                <CheckCircle2 size={17} className="toast-icon" aria-hidden="true" />
                <span>{toastMessage}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}

export default App;

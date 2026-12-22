import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Compass, HelpCircle, Magnet, Share2, X } from 'lucide-react';
import {
  formatMinutesAsClock,
  formatWindowRange,
  getGamesInWindow,
  getIcePuckLabel,
  type ClockFormat,
  type LocalGameView,
  type LocalTournamentDay,
  type SnapDirection,
} from '../lib/time';
import { TimelineNowMarker } from './TimelineNowMarker';

export interface SnapGhostState {
  id: number;
  startMin: number;
  durationMin: number;
}

interface RinkTimelineProps {
  activeDay: LocalTournamentDay;
  windowStartMin: number;
  windowDurationMin: number;
  timeZone: string;
  tzAbbr: string;
  clockFormat?: ClockFormat;
  snapMessage: string | null;
  snapKind?: 'snap' | 'info';
  snapCounter: number;
  snapGhost: SnapGhostState | null;
  highlightedNation?: string;
  nextPuckLabel?: string;
  nextPlayDaySummary?: string;
  canUndoSnap?: boolean;
  onUndoSnap?: () => void;
  isAtTournamentEnd?: boolean;
  showEmptyRecoveryCard?: boolean;
  onDragChange: (nextStartMin: number, nextDurationMin: number) => void;
  onDragCommit: (finalStartMin: number, finalDurationMin: number, direction?: SnapDirection) => void;
  onDragCancel?: () => void;
  onSelectDuration: (durationMin: number) => void;
  onSelectPuck: (game: LocalGameView) => void;
  onJumpNextPuck: () => void;
  onShareView: () => Promise<'copied' | 'fallback'>;
}

const FULL_DAY_MINUTES = 1440;
const DEFAULT_WINDOW_MINUTES = 240;
const MIN_DURATION = 150;

const DURATION_PRESETS = [
  { label: '2.5h', minutes: 150 },
  { label: '3h', minutes: 180 },
  { label: '4h', minutes: 240 },
  { label: '6h', minutes: 360 },
] as const;

const DESKTOP_AXIS_HOURS = [0, 4, 8, 12, 16, 20, 24] as const;
const COMPACT_AXIS_HOURS = [0, 6, 12, 18, 24] as const;

function formatAxisHour(hour: number, clockFormat: ClockFormat): string {
  if (clockFormat === '24h') {
    return hour === 24 ? '24:00' : `${String(hour).padStart(2, '0')}:00`;
  }
  if (hour === 0 || hour === 24) return '12 AM';
  if (hour === 12) return '12 PM';
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

function formatCompactClock(totalMinutes: number, clockFormat: ClockFormat): string {
  if (clockFormat === '24h') {
    return formatMinutesAsClock(totalMinutes, '24h');
  }
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const suffix = hour24 >= 12 ? 'p' : 'a';
  const hour12 = hour24 % 12 || 12;
  if (minute === 0) return `${hour12}${suffix}`;
  return `${hour12}:${minute < 10 ? `0${minute}` : minute}${suffix}`;
}

function getCompactIcePuckLabel(game: LocalGameView['game']): string {
  if (game.round === 'Relegation') return 'Rel';
  if (game.round === 'Quarterfinal') return game.away.code;
  if (game.round === 'Semifinal') return game.away.code;
  if (game.round === 'Bronze Medal') return 'Brz';
  if (game.round === 'Gold Medal') return 'Gold';
  return `${game.away.code}/${game.home.code}`;
}

export function RinkTimeline({
  activeDay,
  windowStartMin,
  windowDurationMin,
  timeZone,
  tzAbbr,
  clockFormat = '12h',
  snapMessage,
  snapKind = 'info',
  snapCounter,
  snapGhost,
  highlightedNation = '',
  nextPuckLabel,
  nextPlayDaySummary,
  canUndoSnap = false,
  onUndoSnap,
  isAtTournamentEnd = false,
  showEmptyRecoveryCard = false,
  onDragChange,
  onDragCommit,
  onDragCancel,
  onSelectDuration,
  onSelectPuck,
  onJumpNextPuck,
  onShareView,
}: RinkTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const helpDrawerRef = useRef<HTMLDivElement | null>(null);
  const helpBtnRef = useRef<HTMLButtonElement | null>(null);
  const helpCloseRef = useRef<HTMLButtonElement | null>(null);
  const shareResetTimerRef = useRef<number | null>(null);
  const [liveDrag, setLiveDrag] = useState<{ start: number; duration: number } | null>(null);
  const [activeDragMode, setActiveDragMode] = useState<
    'move' | 'resize-left' | 'resize-right' | 'scrub' | 'puck-or-move' | null
  >(null);
  const [isSnapBloom, setIsSnapBloom] = useState(false);
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const [helpOpen, setHelpOpen] = useState(false);

  const isFullDay = windowDurationMin >= FULL_DAY_MINUTES;

  const dragStateRef = useRef<{
    mode: 'move' | 'resize-left' | 'resize-right' | 'scrub' | 'puck-or-move';
    pointerId: number;
    pointerType: string;
    originClientX: number;
    originClientY: number;
    initialStart: number;
    initialDuration: number;
    latestRawStart: number;
    latestRawDuration: number;
    movedPx: number;
    axisLocked: 'none' | 'horizontal' | 'vertical';
    hasActivatedDrag: boolean;
    puckGame?: LocalGameView;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (shareResetTimerRef.current !== null) {
        window.clearTimeout(shareResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!helpOpen) return;

    helpCloseRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setHelpOpen(false);
        helpBtnRef.current?.focus();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const insideButton = helpBtnRef.current?.contains(target) ?? false;
      const insideDrawer = helpDrawerRef.current?.contains(target) ?? false;
      if (!insideButton && !insideDrawer) {
        setHelpOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [helpOpen]);

  useEffect(() => {
    const handleHelpShortcut = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== '?') return;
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
      if (helpOpen) {
        setHelpOpen(false);
        helpBtnRef.current?.focus();
      } else {
        setHelpOpen(true);
      }
    };

    window.addEventListener('keydown', handleHelpShortcut);
    return () => window.removeEventListener('keydown', handleHelpShortcut);
  }, [helpOpen]);

  useEffect(() => {
    if (snapCounter === 0) return;
    setIsSnapBloom(true);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }
    } catch {
      // Optional haptics
    }
    const timer = window.setTimeout(() => setIsSnapBloom(false), 620);
    return () => window.clearTimeout(timer);
  }, [snapCounter]);

  const pxToMinutes = useCallback((deltaPx: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const width = el.getBoundingClientRect().width;
    if (width <= 0) return 0;
    return (deltaPx / width) * 1440;
  }, []);

  const clientXToMinutes = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * 1440;
  }, []);

  const quantize5 = (raw: number, duration: number) =>
    Math.max(0, Math.min(1440 - duration, Math.round(raw / 5) * 5));

  const startPointerInteraction = (
    e: React.PointerEvent,
    mode: 'move' | 'resize-left' | 'resize-right' | 'scrub' | 'puck-or-move',
    puckGame?: LocalGameView
  ) => {
    if (activeDay.isRestDay) return;
    if (isFullDay && (mode === 'move' || mode === 'scrub')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();

    const isTouch = e.pointerType === 'touch';
    const target = e.currentTarget as HTMLElement;
    if (!isTouch) {
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or detached pointers may reject capture
      }
    }

    let initialStart = windowStartMin;
    const initialDuration = windowDurationMin;

    if (mode === 'scrub') {
      const clickMin = clientXToMinutes(e.clientX);
      initialStart = Math.max(0, Math.min(1440 - initialDuration, clickMin - initialDuration / 2));
      // For mouse/pen, update immediately; for touch, wait until tap-up or horizontal intent
      // so vertical page scrolls over the rink never hijack or shift the window.
      if (!isTouch) {
        onDragChange(quantize5(initialStart, initialDuration), initialDuration);
      }
    }

    dragStateRef.current = {
      mode,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      originClientX: e.clientX,
      originClientY: e.clientY,
      initialStart,
      initialDuration,
      latestRawStart: initialStart,
      latestRawDuration: initialDuration,
      movedPx: 0,
      axisLocked: isTouch ? 'none' : 'horizontal',
      hasActivatedDrag: !isTouch && mode === 'scrub',
      puckGame,
    };

    if (!isTouch && (mode === 'move' || mode === 'resize-left' || mode === 'resize-right')) {
      setActiveDragMode(mode);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const deltaPx = e.clientX - drag.originClientX;
    const deltaPy = e.clientY - drag.originClientY;
    const absX = Math.abs(deltaPx);
    const absY = Math.abs(deltaPy);

    if (drag.pointerType === 'touch' && drag.axisLocked === 'none') {
      if (absY >= 8 && absY > absX) {
        // Yield immediately to vertical page scrolling
        drag.axisLocked = 'vertical';
        dragStateRef.current = null;
        setLiveDrag(null);
        setActiveDragMode(null);
        return;
      }
      if (absX < 6) {
        return;
      }
      drag.axisLocked = 'horizontal';
      const target = e.currentTarget as HTMLElement;
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or cancelled pointers may reject capture
      }
    }

    drag.movedPx = Math.max(drag.movedPx, absX);

    if ((drag.mode === 'puck-or-move' || drag.mode === 'scrub') && drag.movedPx < 6) {
      return;
    }

    drag.hasActivatedDrag = true;
    setActiveDragMode(drag.mode);

    const deltaMin = pxToMinutes(deltaPx);
    let rawStart = drag.initialStart;
    let rawDuration = drag.initialDuration;

    if (drag.mode === 'move' || drag.mode === 'scrub' || drag.mode === 'puck-or-move') {
      rawStart = Math.max(0, Math.min(1440 - drag.initialDuration, drag.initialStart + deltaMin));
    } else if (drag.mode === 'resize-left') {
      const fixedEnd = drag.initialStart + drag.initialDuration;
      rawStart = Math.max(0, Math.min(fixedEnd - MIN_DURATION, drag.initialStart + deltaMin));
      rawDuration = Math.max(MIN_DURATION, fixedEnd - rawStart);
    } else if (drag.mode === 'resize-right') {
      const rawEnd = Math.max(
        drag.initialStart + MIN_DURATION,
        Math.min(1440, drag.initialStart + drag.initialDuration + deltaMin)
      );
      rawDuration = Math.max(MIN_DURATION, rawEnd - drag.initialStart);
    }

    drag.latestRawStart = rawStart;
    drag.latestRawDuration = rawDuration;
    setLiveDrag({ start: rawStart, duration: rawDuration });

    const qDuration =
      drag.mode === 'resize-left' || drag.mode === 'resize-right'
        ? Math.max(MIN_DURATION, Math.round(rawDuration / 15) * 15)
        : drag.initialDuration;
    const qStart = quantize5(rawStart, qDuration);
    onDragChange(qStart, qDuration);
  };

  const finishPointerInteraction = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setLiveDrag(null);
    setActiveDragMode(null);

    if (drag.axisLocked === 'vertical') {
      return;
    }

    if (drag.mode === 'puck-or-move' && drag.movedPx < 6 && drag.puckGame) {
      onSelectPuck(drag.puckGame);
      return;
    }

    if (
      drag.pointerType === 'touch' &&
      !drag.hasActivatedDrag &&
      (drag.mode === 'move' || drag.mode === 'resize-left' || drag.mode === 'resize-right')
    ) {
      return;
    }

    const finalDuration =
      drag.mode === 'resize-left' || drag.mode === 'resize-right'
        ? Math.max(MIN_DURATION, Math.round(drag.latestRawDuration / 15) * 15)
        : drag.initialDuration;
    const finalStart = quantize5(drag.latestRawStart, finalDuration);
    onDragCommit(finalStart, finalDuration);
  };

  const cancelPointerInteraction = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const hadActivatedDrag = drag.hasActivatedDrag;
    dragStateRef.current = null;
    setLiveDrag(null);
    setActiveDragMode(null);
    if (hadActivatedDrag) {
      onDragCancel?.();
    }
  };

  const handleSledKeyDown = (e: React.KeyboardEvent) => {
    if (isFullDay && !activeDay.isRestDay) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === '[') {
        e.preventDefault();
        const target =
          e.key === 'ArrowLeft'
            ? activeDay.games[activeDay.games.length - 1]
            : activeDay.games[0];
        if (target) {
          onSelectPuck(target);
        } else {
          const fallbackStart = Math.max(
            0,
            Math.min(1440 - DEFAULT_WINDOW_MINUTES, 12 * 60)
          );
          onDragCommit(
            fallbackStart,
            DEFAULT_WINDOW_MINUTES,
            e.key === 'ArrowLeft' ? 'backward' : 'forward'
          );
        }
        return;
      }
      if (e.key === ']') {
        e.preventDefault();
        return;
      }
    }

    const step = e.shiftKey ? 60 : 15;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = Math.max(0, windowStartMin - step);
      onDragCommit(next, windowDurationMin, 'backward');
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(1440 - windowDurationMin, windowStartMin + step);
      onDragCommit(next, windowDurationMin, 'forward');
    } else if (e.key === '[') {
      e.preventDefault();
      const nextDur = Math.max(MIN_DURATION, windowDurationMin - 30);
      onDragCommit(windowStartMin, nextDur, 'forward');
    } else if (e.key === ']') {
      e.preventDefault();
      const nextDur = Math.min(1440 - windowStartMin, windowDurationMin + 30);
      onDragCommit(windowStartMin, nextDur, 'forward');
    }
  };

  const handleShareClick = async () => {
    if (shareResetTimerRef.current !== null) {
      window.clearTimeout(shareResetTimerRef.current);
      shareResetTimerRef.current = null;
    }
    const result = await onShareView();
    setShareState(result);
    shareResetTimerRef.current = window.setTimeout(() => {
      shareResetTimerRef.current = null;
      setShareState('idle');
    }, 2200);
  };

  const visualStartMin = liveDrag ? liveDrag.start : windowStartMin;
  const visualDurationMin = liveDrag ? liveDrag.duration : windowDurationMin;

  const leftPct = (visualStartMin / 1440) * 100;
  const widthPct = (visualDurationMin / 1440) * 100;
  const rightEdgePct = leftPct + widthPct;

  const matchingGames = getGamesInWindow(
    activeDay.games,
    windowStartMin,
    windowDurationMin
  );
  const matchingIds = new Set(matchingGames.map((g) => g.game.id));
  const matchingCount = matchingGames.length;
  const totalGames = activeDay.games.length;

  const puckStaggers: (0 | 1)[] = [];
  for (let i = 0; i < activeDay.games.length; i += 1) {
    const current = activeDay.games[i];
    const prev = i > 0 ? activeDay.games[i - 1] : null;
    if (
      prev &&
      current.localMinutesFromMidnight - prev.localMinutesFromMidnight < 165
    ) {
      puckStaggers.push(puckStaggers[i - 1] === 0 ? 1 : 0);
    } else {
      puckStaggers.push(0);
    }
  }

  const windowLabel = formatWindowRange(
    windowStartMin,
    windowDurationMin,
    tzAbbr,
    clockFormat
  );

  const windowHeading = activeDay.isRestDay
    ? `Rest day (${activeDay.shortLabel})`
    : windowLabel;

  const deckSubcopy = activeDay.isRestDay
    ? nextPlayDaySummary || 'No tournament games are scheduled on this date.'
    : isFullDay
      ? `Showing all games on ${activeDay.shortLabel}. Pick a shorter window or click any puck to focus.`
      : `Drag the lit ice window across ${activeDay.shortLabel} or resize its side tabs`;

  const isMagneticSnapFeedback = Boolean(snapMessage && snapKind === 'snap');
  const isInfoFeedback = Boolean(snapMessage && snapKind === 'info');
  const snapFeedbackState = isMagneticSnapFeedback
    ? 'true'
    : isInfoFeedback
      ? 'info'
      : 'false';

  const sledTransition = liveDrag
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 520, damping: 38, mass: 0.7 };

  return (
    <section className="rink-deck" aria-label="Interactive ice rink free-time window">
      <div className="rink-deck-header">
        <div className="rink-window-readout">
          <div className="rink-heading-row">
            <h2 className="rink-heading tabular" data-testid="window-readout">
              {windowHeading}
            </h2>
            <div className="help-anchor">
              <button
                ref={helpBtnRef}
                type="button"
                className="help-btn"
                data-testid="rink-help-btn"
                aria-expanded={helpOpen}
                aria-controls={helpOpen ? 'rink-help-popover' : undefined}
                aria-label="How the schedule works"
                onClick={() => setHelpOpen((prev) => !prev)}
              >
                <HelpCircle size={14} aria-hidden="true" />
                <span>Guide</span>
              </button>
            </div>
          </div>
          <div className="rink-deck-sub">
            <p className="rink-range-detail">{deckSubcopy}</p>
            {!activeDay.isRestDay && !isFullDay && (
              <span className="rink-fit-cue">Full 2.5h games only</span>
            )}
          </div>
        </div>

        <div className="duration-bar" role="group" aria-label="Free-time window length">
          <span className="duration-label">Window:</span>
          {DURATION_PRESETS.map((opt) => (
            <button
              key={opt.minutes}
              type="button"
              className="duration-btn tabular"
              aria-label={`${opt.label} window`}
              aria-pressed={!activeDay.isRestDay && windowDurationMin === opt.minutes}
              disabled={activeDay.isRestDay}
              onClick={() => onSelectDuration(opt.minutes)}
            >
              {opt.label}
            </button>
          ))}
          <span className="duration-divider" aria-hidden="true" />
          <button
            type="button"
            className="duration-btn duration-btn-all tabular"
            aria-label="All day window"
            aria-pressed={!activeDay.isRestDay && isFullDay}
            disabled={activeDay.isRestDay}
            onClick={() =>
              onSelectDuration(isFullDay ? DEFAULT_WINDOW_MINUTES : FULL_DAY_MINUTES)
            }
          >
            All
          </button>
        </div>
      </div>

      {helpOpen && (
        <div
          ref={helpDrawerRef}
          id="rink-help-popover"
          className="help-drawer"
          data-testid="rink-help-popover"
          role="region"
          aria-labelledby="rink-help-title"
        >
          <div className="help-popover-header">
            <span id="rink-help-title" className="help-popover-title">
              Schedule guide
            </span>
            <button
              ref={helpCloseRef}
              type="button"
              className="help-close-btn"
              aria-label="Close guide"
              onClick={() => {
                setHelpOpen(false);
                helpBtnRef.current?.focus();
              }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <ul className="help-popover-list">
            <li>
              <strong>2.5h duration bars:</strong> Every game lasts about 2.5 hours. Solid
              bars fit your window; dashed bars fall outside.
            </li>
            <li>
              <strong>Colors:</strong> Red marks games fitting your window, gold marks medal
              games, and blue marks your highlighted team.
            </li>
            <li>
              <strong>Magnetic snap and Undo:</strong> Dropping an empty window snaps to the
              next puck drop. Press <code>Undo</code> or <code>z</code> anytime to step back.
            </li>
            <li>
              <strong>Controls:</strong> Drag or resize the window, tap a puck to focus it,
              use arrow keys on dates or the window (<code>Shift</code> for 1h,{' '}
              <code>[</code> and <code>]</code> to resize), or press <code>?</code> for this
              guide.
            </li>
          </ul>
        </div>
      )}

      <div className="rink-stage-outer">
        <div className="rink-boards-shell">
          <div
            className="rink-surface"
            data-testid="rink-surface"
            data-rest-day={activeDay.isRestDay ? 'true' : 'false'}
            onPointerDown={(e) => {
              if (activeDay.isRestDay) return;
              startPointerInteraction(e, 'scrub');
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={finishPointerInteraction}
            onPointerCancel={cancelPointerInteraction}
          >
            <div className="rink-floodlight-beams" aria-hidden="true" />
            <div className="rink-ice-texture" aria-hidden="true" />

            {/* Authentic circular-geometry IIHF rink markings */}
            <div className="rink-markings" aria-hidden="true">
              <div className="rink-line-goal-l" />
              <div className="rink-line-goal-r" />
              <div className="rink-crease-l" />
              <div className="rink-crease-r" />
              <div className="rink-line-blue-l" />
              <div className="rink-line-blue-r" />
              <div className="rink-line-center" />
              <div className="rink-center-circle" />
              <div className="rink-center-dot" />
              <div className="rink-end-circle rink-end-tl" />
              <div className="rink-end-circle rink-end-bl" />
              <div className="rink-end-circle rink-end-tr" />
              <div className="rink-end-circle rink-end-br" />
              <div className="rink-faceoff-dot rink-dot-tl" />
              <div className="rink-faceoff-dot rink-dot-bl" />
              <div className="rink-faceoff-dot rink-dot-tr" />
              <div className="rink-faceoff-dot rink-dot-br" />
              <div className="rink-faceoff-dot rink-dot-ntl" />
              <div className="rink-faceoff-dot rink-dot-nbl" />
              <div className="rink-faceoff-dot rink-dot-ntr" />
              <div className="rink-faceoff-dot rink-dot-nbr" />
            </div>

          {/* Celebratory arena-wide crimson goal-light bloom on magnetic snap */}
          <AnimatePresence>
            {isSnapBloom && (
              <motion.div
                key={snapCounter}
                className="goal-light-bloom"
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 1, 0.55, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.58, ease: 'easeOut' }}
                aria-hidden="true"
              />
            )}
          </AnimatePresence>

          {/* Inset 24h track: prevents midnight/late-night clipping */}
          <div ref={trackRef} className="rink-track">
            {!activeDay.isRestDay && (
              <>
                <motion.div
                  className="frost-mask frost-mask-left"
                  initial={false}
                  animate={{ right: `${100 - leftPct}%` }}
                  transition={sledTransition}
                  aria-hidden="true"
                />
                <motion.div
                  className="frost-mask frost-mask-right"
                  initial={false}
                  animate={{ left: `${rightEdgePct}%` }}
                  transition={sledTransition}
                  aria-hidden="true"
                />

                {/* Skate-carve fading trail when an empty window magnetically snaps */}
                <AnimatePresence>
                  {snapGhost && (
                    <motion.div
                      key={snapGhost.id}
                      className="snap-ghost"
                      style={{
                        left: `${(snapGhost.startMin / 1440) * 100}%`,
                        width: `${(snapGhost.durationMin / 1440) * 100}%`,
                      }}
                      initial={{ opacity: 0.72 }}
                      animate={{ opacity: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.65, ease: 'easeOut' }}
                      aria-hidden="true"
                    />
                  )}
                </AnimatePresence>

                {/* Draggable Swiss Rink Detent Window Sled */}
                <motion.div
                  className="window-sled"
                  data-testid="window-sled"
                  data-snapped={isSnapBloom}
                  data-dragging={activeDragMode !== null ? 'true' : undefined}
                  data-full-day={isFullDay ? 'true' : 'false'}
                  role="slider"
                  tabIndex={0}
                  aria-label="Free-time window on ice rink"
                  aria-describedby="rink-keyboard-hint"
                  aria-valuemin={0}
                  aria-valuemax={1440 - windowDurationMin}
                  aria-valuenow={windowStartMin}
                  aria-valuetext={
                    isFullDay
                      ? `Full day showing all games on ${activeDay.shortLabel}. Press Left, Right, or [ to narrow to a 4-hour window.`
                      : windowLabel
                  }
                  initial={false}
                  animate={{
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                  }}
                  transition={sledTransition}
                  onPointerDown={(e) => startPointerInteraction(e, 'move')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishPointerInteraction}
                  onPointerCancel={cancelPointerInteraction}
                  onKeyDown={handleSledKeyDown}
                />

                {/* Sibling external resize handles at z-index 9 so they ALWAYS hit-test above pucks */}
                {!isFullDay && (
                  <>
                    <motion.div
                      className="resize-handle resize-handle-left"
                      data-testid="resize-left"
                      data-dragging={activeDragMode === 'resize-left' ? 'true' : undefined}
                      aria-hidden="true"
                      initial={false}
                      animate={{ left: `${leftPct}%` }}
                      transition={sledTransition}
                      onPointerDown={(e) => startPointerInteraction(e, 'resize-left')}
                      onPointerMove={handlePointerMove}
                      onPointerUp={finishPointerInteraction}
                      onPointerCancel={cancelPointerInteraction}
                    >
                      <span className="resize-handle-grip" />
                    </motion.div>
                    <motion.div
                      className="resize-handle resize-handle-right"
                      data-testid="resize-right"
                      data-dragging={activeDragMode === 'resize-right' ? 'true' : undefined}
                      aria-hidden="true"
                      initial={false}
                      animate={{ left: `${rightEdgePct}%` }}
                      transition={sledTransition}
                      onPointerDown={(e) => startPointerInteraction(e, 'resize-right')}
                      onPointerMove={handlePointerMove}
                      onPointerUp={finishPointerInteraction}
                      onPointerCancel={cancelPointerInteraction}
                    >
                      <span className="resize-handle-grip" />
                    </motion.div>
                  </>
                )}
              </>
            )}

            {/* Proportional 150-minute duration trails below puck markers */}
            {activeDay.games.map((gv) => {
              const startPercent = (gv.localMinutesFromMidnight / 1440) * 100;
              const rawWidth = (gv.game.durationMinutes / 1440) * 100;
              const isClamped = startPercent + rawWidth > 100;
              const clampedWidth = Math.min(rawWidth, Math.max(0, 100 - startPercent));
              const fits = matchingIds.has(gv.game.id);
              const isMedal = Boolean(
                gv.game.isMedalGame ||
                  gv.game.round === 'Gold Medal' ||
                  gv.game.round === 'Bronze Medal'
              );
              const isNationMatch =
                Boolean(highlightedNation) &&
                (gv.game.away.code === highlightedNation ||
                  gv.game.home.code === highlightedNation);
              const isNationDim = Boolean(highlightedNation) && !isNationMatch;

              return (
                <div
                  key={`trail-${gv.game.id}`}
                  className="puck-duration-trail"
                  data-trail-game-id={gv.game.id}
                  data-in-window={fits ? 'true' : 'false'}
                  data-medal={isMedal ? 'true' : 'false'}
                  data-clamped={isClamped ? 'true' : undefined}
                  data-nation-match={isNationMatch ? 'true' : undefined}
                  data-nation-dim={isNationDim ? 'true' : undefined}
                  style={{
                    left: `${startPercent}%`,
                    width: `${clampedWidth}%`,
                  }}
                  aria-hidden="true"
                />
              );
            })}

            {/* Current local-time vertical marker when viewing today during the tournament */}
            <TimelineNowMarker
              timeZone={timeZone}
              activeDayKey={activeDay.dateKey}
              clockFormat={clockFormat}
            />

            {/* Puck-drop markers on the ice (tap selects puck; drag slides window) */}
            {activeDay.games.map((gv, index) => {
              const pct = (gv.localMinutesFromMidnight / 1440) * 100;
              const isActive = matchingIds.has(gv.game.id);
              const isMedal = Boolean(
                gv.game.isMedalGame ||
                  gv.game.round === 'Gold Medal' ||
                  gv.game.round === 'Bronze Medal'
              );
              const isNationMatch =
                Boolean(highlightedNation) &&
                (gv.game.away.code === highlightedNation ||
                  gv.game.home.code === highlightedNation);
              const isNationDim = Boolean(highlightedNation) && !isNationMatch;
              const staggerLevel = puckStaggers[index] ?? 0;
              const compactTime = formatCompactClock(
                gv.localMinutesFromMidnight,
                clockFormat
              );
              const iceLabel = getIcePuckLabel(gv.game);
              const [compactAway, compactHome] = getCompactIcePuckLabel(gv.game).split('/');
              const edgeAlign = pct < 6 ? 'left' : pct > 86 ? 'right' : undefined;

              return (
                <button
                  key={gv.game.id}
                  type="button"
                  className="puck-marker"
                  data-active={isActive}
                  data-medal={isMedal}
                  data-stagger={staggerLevel}
                  data-nation-match={isNationMatch ? 'true' : undefined}
                  data-nation-dim={isNationDim ? 'true' : undefined}
                  data-game-id={gv.game.id}
                  style={{ left: `${pct}%` }}
                  aria-label={`Center window on ${gv.game.away.name} vs ${gv.game.home.name} at ${gv.localTimeLabel}`}
                  onPointerDown={(e) => startPointerInteraction(e, 'puck-or-move', gv)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishPointerInteraction}
                  onPointerCancel={cancelPointerInteraction}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPuck(gv);
                    }
                  }}
                >
                  <span className="puck-label tabular" data-edge={edgeAlign}>
                    {compactTime}
                  </span>
                  <span className="puck-disc" />
                  <span className="puck-matchup-mini" data-edge={edgeAlign}>
                    <span className="puck-matchup-full">{iceLabel}</span>
                    <span className="puck-matchup-compact">
                      {compactAway}
                      {compactHome && (
                        <>
                          /<wbr />
                          {compactHome}
                        </>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Clean interactive Rest Day overlay */}
          {activeDay.isRestDay && (
            <div className="rink-rest-banner">
              <button
                type="button"
                className="rink-rest-btn"
                data-testid="rink-rest-btn"
                onClick={onJumpNextPuck}
              >
                {nextPuckLabel ? `Jump to ${nextPuckLabel}` : 'Jump to next puck drop'}
              </button>
            </div>
          )}
          </div>
        </div>

        {/* Exact percentage-aligned Hour Axis (desktop 4h ticks, compact <=420px 6h ticks) */}
        <div className="rink-axis rink-axis-desktop tabular" aria-hidden="true">
          {DESKTOP_AXIS_HOURS.map((hour, idx) => (
            <span
              key={`desktop-${hour}`}
              className="rink-axis-tick"
              data-first={idx === 0}
              data-last={idx === DESKTOP_AXIS_HOURS.length - 1}
              style={{ left: `${(hour / 24) * 100}%` }}
            >
              {formatAxisHour(hour, clockFormat)}
            </span>
          ))}
        </div>

        <div className="rink-axis rink-axis-compact tabular" aria-hidden="true">
          {COMPACT_AXIS_HOURS.map((hour, idx) => (
            <span
              key={`compact-${hour}`}
              className="rink-axis-tick"
              data-first={idx === 0}
              data-last={idx === COMPACT_AXIS_HOURS.length - 1}
              style={{ left: `${(hour / 24) * 100}%` }}
            >
              {formatAxisHour(hour, clockFormat)}
            </span>
          ))}
        </div>

        {!activeDay.isRestDay && (
          <p id="rink-keyboard-hint" className="rink-keyboard-hint">
            {isFullDay
              ? 'Keyboard: Press Left, Right, or [ to narrow from All day to a 4-hour window.'
              : 'Keyboard: Left and Right move 15m, Shift + Arrow moves 1h, [ and ] resize.'}
          </p>
        )}
      </div>

      <div className="rink-footer-row">
        <div className="rink-status-group">
          <div
            className="snap-feedback"
            data-snapped={snapFeedbackState}
            data-testid="snap-feedback"
            role="status"
            aria-live="polite"
          >
            {snapMessage ? (
              <>
                {isMagneticSnapFeedback && <Magnet size={13} aria-hidden="true" />}
                <span>{snapMessage}</span>
              </>
            ) : activeDay.isRestDay ? null : matchingCount === 0 ? (
              <span>
                {liveDrag !== null
                  ? 'Empty window: release to snap to the next puck drop.'
                  : `0 of ${totalGames} ${totalGames === 1 ? 'game fits' : 'games fit'}`}
              </span>
            ) : matchingCount < totalGames ? (
              <span>
                {matchingCount} of {totalGames} {totalGames === 1 ? 'game' : 'games'}{' '}
                {matchingCount === 1 ? 'fits' : 'fit'} ({totalGames - matchingCount} outside
                window)
              </span>
            ) : (
              <span>
                {matchingCount} of {totalGames} {totalGames === 1 ? 'game' : 'games'}{' '}
                {matchingCount === 1 ? 'fits' : 'fit'}
              </span>
            )}
          </div>

          {canUndoSnap && onUndoSnap && (
            <button
              type="button"
              className="undo-snap-btn"
              data-testid="undo-snap-btn"
              onClick={onUndoSnap}
            >
              Undo
            </button>
          )}
        </div>

        <div className="rink-quick-actions">
          <button
            type="button"
            className="ghost-action-btn"
            data-testid="share-view-btn"
            data-share-state={shareState}
            onClick={handleShareClick}
          >
            {shareState === 'copied' ? (
              <>
                <Check size={14} aria-hidden="true" />
                <span>Link copied</span>
              </>
            ) : shareState === 'fallback' ? (
              <>
                <Share2 size={14} aria-hidden="true" />
                <span>URL updated</span>
              </>
            ) : (
              <>
                <Share2 size={14} aria-hidden="true" />
                <span>Share window</span>
              </>
            )}
          </button>

          {!activeDay.isRestDay && !showEmptyRecoveryCard && (
            <button
              type="button"
              className="ghost-action-btn"
              data-testid="next-puck-btn"
              onClick={onJumpNextPuck}
            >
              <Compass size={14} aria-hidden="true" />
              <span>{isAtTournamentEnd ? 'Back to Opening Day' : 'Next puck drop'}</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

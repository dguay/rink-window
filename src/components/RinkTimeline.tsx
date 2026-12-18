import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Compass, Magnet, Share2 } from 'lucide-react';
import {
  formatMinutesAsClock,
  getGamesInWindow,
  getIcePuckLabel,
  type LocalGameView,
  type LocalTournamentDay,
  type SnapDirection,
} from '../lib/time';

export interface SnapGhostState {
  id: number;
  startMin: number;
  durationMin: number;
}

interface RinkTimelineProps {
  activeDay: LocalTournamentDay;
  windowStartMin: number;
  windowDurationMin: number;
  tzAbbr: string;
  snapMessage: string;
  snapCounter: number;
  snapGhost: SnapGhostState | null;
  onDragChange: (nextStartMin: number, nextDurationMin: number) => void;
  onDragCommit: (finalStartMin: number, finalDurationMin: number, direction?: SnapDirection) => void;
  onSelectDuration: (durationMin: number) => void;
  onSelectPuck: (game: LocalGameView) => void;
  onJumpNextPuck: () => void;
  onShareView: () => void;
}

const DURATION_OPTIONS = [
  { label: '2.5h', minutes: 150 },
  { label: '3h', minutes: 180 },
  { label: '4h', minutes: 240 },
  { label: '6h', minutes: 360 },
  { label: 'All', ariaLabel: 'Full day', minutes: 1440 },
] as const;

const AXIS_TICKS = [
  { label: '12 AM', pct: 0 },
  { label: '4 AM', pct: (4 / 24) * 100 },
  { label: '8 AM', pct: (8 / 24) * 100 },
  { label: '12 PM', pct: 50 },
  { label: '4 PM', pct: (16 / 24) * 100 },
  { label: '8 PM', pct: (20 / 24) * 100 },
  { label: '12 AM', pct: 100 },
];

const MIN_DURATION = 150;

function formatCompactClock(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const suffix = hour24 >= 12 ? 'p' : 'a';
  const hour12 = hour24 % 12 || 12;
  if (minute === 0) return `${hour12}${suffix}`;
  return `${hour12}:${minute < 10 ? `0${minute}` : minute}${suffix}`;
}

export function RinkTimeline({
  activeDay,
  windowStartMin,
  windowDurationMin,
  tzAbbr,
  snapMessage,
  snapCounter,
  snapGhost,
  onDragChange,
  onDragCommit,
  onSelectDuration,
  onSelectPuck,
  onJumpNextPuck,
  onShareView,
}: RinkTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [liveDrag, setLiveDrag] = useState<{ start: number; duration: number } | null>(null);
  const [isSnapBloom, setIsSnapBloom] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const dragStateRef = useRef<{
    mode: 'move' | 'resize-left' | 'resize-right' | 'scrub' | 'puck-or-move';
    pointerId: number;
    originClientX: number;
    initialStart: number;
    initialDuration: number;
    latestRawStart: number;
    latestRawDuration: number;
    movedPx: number;
    puckGame?: LocalGameView;
  } | null>(null);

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
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);

    let initialStart = windowStartMin;
    const initialDuration = windowDurationMin;

    if (mode === 'scrub') {
      const clickMin = clientXToMinutes(e.clientX);
      initialStart = Math.max(0, Math.min(1440 - initialDuration, clickMin - initialDuration / 2));
      // On bare ice tap/scrub, update state with spring transition until the user actually drags
      onDragChange(quantize5(initialStart, initialDuration), initialDuration);
    }

    dragStateRef.current = {
      mode,
      pointerId: e.pointerId,
      originClientX: e.clientX,
      initialStart,
      initialDuration,
      latestRawStart: initialStart,
      latestRawDuration: initialDuration,
      movedPx: 0,
      puckGame,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const deltaPx = e.clientX - drag.originClientX;
    drag.movedPx = Math.max(drag.movedPx, Math.abs(deltaPx));

    if ((drag.mode === 'puck-or-move' || drag.mode === 'scrub') && drag.movedPx < 6) {
      return;
    }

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

    if (drag.mode === 'puck-or-move' && drag.movedPx < 6 && drag.puckGame) {
      onSelectPuck(drag.puckGame);
      return;
    }

    const finalDuration =
      drag.mode === 'resize-left' || drag.mode === 'resize-right'
        ? Math.max(MIN_DURATION, Math.round(drag.latestRawDuration / 15) * 15)
        : drag.initialDuration;
    const finalStart = quantize5(drag.latestRawStart, finalDuration);
    onDragCommit(finalStart, finalDuration);
  };

  const handleSledKeyDown = (e: React.KeyboardEvent) => {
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

  const handleShareClick = () => {
    onShareView();
    setShareCopied(true);
    window.setTimeout(() => setShareCopied(false), 2000);
  };

  const visualStartMin = liveDrag ? liveDrag.start : windowStartMin;
  const visualDurationMin = liveDrag ? liveDrag.duration : windowDurationMin;

  const windowEndMin = windowStartMin + windowDurationMin;
  const leftPct = (visualStartMin / 1440) * 100;
  const widthPct = (visualDurationMin / 1440) * 100;
  const rightEdgePct = leftPct + widthPct;
  const rightMaskPct = Math.max(0, 100 - rightEdgePct);

  const matchingGames = getGamesInWindow(
    activeDay.games,
    windowStartMin,
    windowDurationMin
  );
  const matchingIds = new Set(matchingGames.map((g) => g.game.id));

  const endLabel =
    windowEndMin >= 1440 ? '12:00 AM (+1d)' : formatMinutesAsClock(windowEndMin);
  const windowLabel =
    windowDurationMin >= 1440
      ? `Full day (${tzAbbr})`
      : `${formatMinutesAsClock(windowStartMin)} to ${endLabel} (${tzAbbr})`;

  const sledTransition = liveDrag
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 520, damping: 38, mass: 0.7 };

  return (
    <section className="rink-deck" aria-label="Interactive ice rink free-time window">
      <div className="rink-deck-header">
        <div className="rink-window-readout">
          <h2 className="rink-heading tabular" data-testid="window-readout">
            {windowLabel}
          </h2>
          <p className="rink-range-detail">
            Drag the lit ice window across {activeDay.shortLabel} or resize its side tabs
          </p>
        </div>

        <div className="duration-bar" role="group" aria-label="Free-time window length">
          <span className="duration-label">Window:</span>
          {DURATION_OPTIONS.map((opt) => (
            <button
              key={opt.minutes}
              type="button"
              className="duration-btn tabular"
              aria-label={'ariaLabel' in opt ? opt.ariaLabel : `${opt.label} window`}
              aria-pressed={windowDurationMin === opt.minutes}
              onClick={() => onSelectDuration(opt.minutes)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rink-stage-outer">
        <div
          className="rink-surface"
          data-testid="rink-surface"
          onPointerDown={(e) => startPointerInteraction(e, 'scrub')}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointerInteraction}
          onPointerCancel={finishPointerInteraction}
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
                  animate={{ width: `calc(${leftPct}% + 28px)` }}
                  transition={sledTransition}
                  aria-hidden="true"
                />
                <motion.div
                  className="frost-mask frost-mask-right"
                  initial={false}
                  animate={{ width: `calc(${rightMaskPct}% + 28px)` }}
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
                  role="slider"
                  tabIndex={0}
                  aria-label="Free-time window on ice rink"
                  aria-valuemin={0}
                  aria-valuemax={1440 - windowDurationMin}
                  aria-valuenow={windowStartMin}
                  aria-valuetext={windowLabel}
                  initial={false}
                  animate={{
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                  }}
                  transition={sledTransition}
                  onPointerDown={(e) => startPointerInteraction(e, 'move')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishPointerInteraction}
                  onPointerCancel={finishPointerInteraction}
                  onKeyDown={handleSledKeyDown}
                >
                  <div className="window-sled-specular" aria-hidden="true" />
                </motion.div>

                {/* Sibling external resize handles at z-index 9 so they ALWAYS hit-test above pucks */}
                {windowDurationMin < 1440 && (
                  <>
                    <motion.div
                      className="resize-handle resize-handle-left"
                      data-testid="resize-left"
                      aria-hidden="true"
                      initial={false}
                      animate={{ left: `${leftPct}%` }}
                      transition={sledTransition}
                      onPointerDown={(e) => startPointerInteraction(e, 'resize-left')}
                      onPointerMove={handlePointerMove}
                      onPointerUp={finishPointerInteraction}
                      onPointerCancel={finishPointerInteraction}
                    >
                      <span className="resize-handle-grip" />
                    </motion.div>
                    <motion.div
                      className="resize-handle resize-handle-right"
                      data-testid="resize-right"
                      aria-hidden="true"
                      initial={false}
                      animate={{ left: `${rightEdgePct}%` }}
                      transition={sledTransition}
                      onPointerDown={(e) => startPointerInteraction(e, 'resize-right')}
                      onPointerMove={handlePointerMove}
                      onPointerUp={finishPointerInteraction}
                      onPointerCancel={finishPointerInteraction}
                    >
                      <span className="resize-handle-grip" />
                    </motion.div>
                  </>
                )}
              </>
            )}

            {/* Puck-drop markers on the ice (tap selects puck; drag slides window) */}
            {activeDay.games.map((gv, index) => {
              const pct = (gv.localMinutesFromMidnight / 1440) * 100;
              const isActive = matchingIds.has(gv.game.id);
              const isUpperLane = index % 2 === 0;
              const compactTime = formatCompactClock(gv.localMinutesFromMidnight);
              const iceLabel = getIcePuckLabel(gv.game);
              const edgeAlign = pct < 6 ? 'left' : pct > 94 ? 'right' : 'center';

              return (
                <button
                  key={gv.game.id}
                  type="button"
                  className="puck-marker"
                  data-active={isActive}
                  data-medal={Boolean(gv.game.isMedalGame)}
                  data-game-id={gv.game.id}
                  style={{ left: `${pct}%` }}
                  aria-label={`Center window on ${gv.game.away.name} vs ${gv.game.home.name} at ${gv.localTimeLabel}`}
                  onPointerDown={(e) => startPointerInteraction(e, 'puck-or-move', gv)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishPointerInteraction}
                  onPointerCancel={finishPointerInteraction}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPuck(gv);
                    }
                  }}
                >
                  {isUpperLane && (
                    <span
                      className="puck-label tabular"
                      data-edge={edgeAlign}
                      style={{ bottom: 'calc(100% + 2px)' }}
                    >
                      {compactTime}
                    </span>
                  )}
                  <span className="puck-disc" />
                  {!isUpperLane && (
                    <span
                      className="puck-label tabular"
                      data-edge={edgeAlign}
                      style={{ top: 'calc(100% + 2px)' }}
                    >
                      {compactTime}
                    </span>
                  )}
                  <span
                    className="puck-matchup-mini"
                    data-edge={edgeAlign}
                    style={
                      isUpperLane
                        ? { top: 'calc(100% + 4px)' }
                        : { bottom: 'calc(100% + 4px)' }
                    }
                  >
                    {iceLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Clean unobstructed Rest Day overlay */}
          {activeDay.isRestDay && (
            <div className="rink-rest-banner">
              <span className="rink-rest-pill">
                Tournament rest day: tap below to jump to the next puck drop
              </span>
            </div>
          )}
        </div>

        {/* Exact percentage-aligned Hour Axis */}
        <div className="rink-axis tabular" aria-hidden="true">
          {AXIS_TICKS.map((tick, idx) => (
            <span
              key={`${tick.label}-${idx}`}
              className="rink-axis-tick"
              data-first={idx === 0}
              data-last={idx === AXIS_TICKS.length - 1}
              style={{ left: `${tick.pct}%` }}
            >
              {tick.label}
            </span>
          ))}
        </div>
      </div>

      <div className="rink-footer-row">
        <div
          className="snap-feedback"
          data-snapped={Boolean(snapMessage)}
          data-testid="snap-feedback"
          role="status"
          aria-live="polite"
        >
          {snapMessage ? (
            <>
              <Magnet size={14} aria-hidden="true" />
              <span>{snapMessage}</span>
            </>
          ) : (
            <span>
              {matchingGames.length === 0
                ? 'Empty window: release to snap to the next puck drop'
                : `${matchingGames.length} of ${activeDay.games.length} game${activeDay.games.length === 1 ? '' : 's'} on ${activeDay.shortLabel} fit your window`}
            </span>
          )}
        </div>

        <div className="rink-quick-actions">
          <button
            type="button"
            className="ghost-action-btn"
            data-testid="share-view-btn"
            onClick={handleShareClick}
          >
            {shareCopied ? (
              <>
                <Check size={14} aria-hidden="true" />
                <span>Link copied</span>
              </>
            ) : (
              <>
                <Share2 size={14} aria-hidden="true" />
                <span>Share window</span>
              </>
            )}
          </button>

          <button
            type="button"
            className="ghost-action-btn"
            data-testid="next-puck-btn"
            onClick={onJumpNextPuck}
          >
            <Compass size={14} aria-hidden="true" />
            <span>Next puck drop</span>
          </button>
        </div>
      </div>
    </section>
  );
}

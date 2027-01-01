import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Compass, HelpCircle, X } from 'lucide-react';
import {
  centerWindowOnGame,
  formatMinutesAsClock,
  formatWindowRange,
  getGamesInWindow,
  getIcePuckLabel,
  type ClockFormat,
  type LocalGameView,
  type LocalTournamentDay,
  type SnapDirection,
} from '../lib/time';
import { getAxisHours, getDayTimelineScale } from '../lib/timelineScale';
import {
  applyRubberbandBounds,
  computeReleaseHandoff,
  createVelocityTracker,
  DEFAULT_RUBBERBAND_CONSTANT,
  FLICK_VELOCITY_THRESHOLD_PX,
  GENTLE_DAMPING_RATIO,
  JUMP_SPRING_RESPONSE_SEC,
  prefersReducedMotion,
  RELEASE_SPRING_RESPONSE_SEC,
  runWindowSpring,
  type VelocityTracker,
  type WindowSpringController,
  type WindowSpringState,
} from '../lib/windowPhysics';
import { ShareMenu } from './ShareMenu';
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
  onCopyLink: () => Promise<'copied' | 'fallback'>;
  onCopyPlan: () => Promise<'copied' | 'fallback'>;
}

const FULL_DAY_MINUTES = 1440;
const DEFAULT_WINDOW_MINUTES = 240;
const MIN_DURATION = 150;

const DURATION_PRESETS = [
  { label: '3h', minutes: 180 },
  { label: '4h', minutes: 240 },
  { label: '6h', minutes: 360 },
] as const;

const RINK_MARKING_CLASSES = [
  'rink-line-goal-l',
  'rink-line-goal-r',
  'rink-crease-l',
  'rink-crease-r',
  'rink-line-blue-l',
  'rink-line-blue-r',
  'rink-line-center',
  'rink-center-circle',
  'rink-center-dot',
  ...['tl', 'bl', 'tr', 'br'].map((p) => `rink-end-circle rink-end-${p}`),
  ...['tl', 'bl', 'tr', 'br', 'ntl', 'nbl', 'ntr', 'nbr'].map((p) => `rink-faceoff-dot rink-dot-${p}`),
];

/** Smallest label spacing, as a share of the sheet, that keeps hour labels apart. */
const AXES = [
  { name: 'desktop', minGapPercent: 9 },
  { name: 'compact', minGapPercent: 17 },
] as const;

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
  if ((game.round === 'Quarterfinal' || game.round === 'Semifinal') && (game.away.isTbd || game.home.isTbd)) return game.away.code;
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
  onCopyLink,
  onCopyPlan,
}: RinkTimelineProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const sledRef = useRef<HTMLDivElement | null>(null);
  const frostLeftRef = useRef<HTMLDivElement | null>(null);
  const frostRightRef = useRef<HTMLDivElement | null>(null);
  const gripLeftRef = useRef<HTMLDivElement | null>(null);
  const gripRightRef = useRef<HTMLDivElement | null>(null);
  const projectionGhostRef = useRef<HTMLDivElement | null>(null);
  const helpDrawerRef = useRef<HTMLDivElement | null>(null);
  const helpBtnRef = useRef<HTMLButtonElement | null>(null);
  const helpCloseRef = useRef<HTMLButtonElement | null>(null);
  const [activeDragMode, setActiveDragMode] = useState<
    'move' | 'resize-left' | 'resize-right' | 'scrub' | 'puck-or-move' | null
  >(null);
  const [rubberbandEdge, setRubberbandEdge] = useState<'left' | 'right' | null>(null);
  const [isGliding, setIsGliding] = useState(false);
  const [releaseSeq, setReleaseSeq] = useState(0);
  const [isSnapBloom, setIsSnapBloom] = useState(false);
  const [isKeyAdjusting, setIsKeyAdjusting] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const isFullDay = windowDurationMin >= FULL_DAY_MINUTES;
  const scale = useMemo(() => getDayTimelineScale(activeDay), [activeDay]);

  const targetLeftPct = scale.toPercent(windowStartMin);
  const targetRightEdgePct = scale.toPercent(windowStartMin + windowDurationMin);
  const targetWidthPct = targetRightEdgePct - targetLeftPct;

  const physRef = useRef<{
    vis: WindowSpringState;
    spring: WindowSpringController | null;
    vel: VelocityTracker;
    handoff: { l: number; w: number; vl: number; d: number; r: number } | null;
    day: string;
    rest: boolean;
  }>({
    vis: { l: targetLeftPct, w: targetWidthPct, vl: 0, vw: 0 },
    spring: null,
    vel: createVelocityTracker(),
    handoff: null,
    day: activeDay.dateKey,
    rest: activeDay.isRestDay,
  });

  const dragStateRef = useRef<{
    mode: 'move' | 'resize-left' | 'resize-right' | 'scrub' | 'puck-or-move';
    pid: number;
    ptype: string;
    ox: number;
    oy: number;
    grabPx: number;
    initStart: number;
    initDur: number;
    rawStart: number;
    rawDur: number;
    visLeftPx: number;
    repStart: number | null;
    repDur: number | null;
    movedPx: number;
    axis: 'none' | 'horizontal' | 'vertical';
    active: boolean;
    caught: boolean;
    puck?: LocalGameView;
  } | null>(null);

  const stopSpring = () => {
    physRef.current.spring?.stop();
    physRef.current.spring = null;
  };

  const queueHandoff = (vl = 0, d = GENTLE_DAMPING_RATIO, r = RELEASE_SPRING_RESPONSE_SEC) => {
    const { l, w } = physRef.current.vis;
    physRef.current.handoff = { l, w, vl, d, r };
    setReleaseSeq((s) => s + 1);
  };

  const applyVisualWindow = (l: number, w: number, vl = 0, vw = 0) => {
    physRef.current.vis = { l, w, vl, vw };
    const r = l + w;
    if (sledRef.current) {
      sledRef.current.style.left = `${l}%`;
      sledRef.current.style.width = `${w}%`;
    }
    if (frostLeftRef.current) frostLeftRef.current.style.right = `${100 - l}%`;
    if (frostRightRef.current) frostRightRef.current.style.left = `${r}%`;
    if (gripLeftRef.current) gripLeftRef.current.style.left = `${l}%`;
    if (gripRightRef.current) gripRightRef.current.style.left = `${r}%`;
  };

  const setProjectionGhost = (projStartMin?: number, durMin = 0, curStartMin = 0) => {
    const g = projectionGhostRef.current;
    if (!g) return;
    if (projStartMin === undefined || prefersReducedMotion() || Math.abs(projStartMin - curStartMin) < 25) {
      g.style.opacity = '0';
      return;
    }
    const pLeft = scale.toPercent(projStartMin);
    g.style.left = `${pLeft}%`;
    g.style.width = `${scale.toPercent(projStartMin + durMin) - pLeft}%`;
    g.style.opacity = '1';
  };

  const projectMove = (curPx: number, dur: number, v: number, trackW: number) => {
    const handoff = computeReleaseHandoff({
      currentPx: curPx,
      minPx: 0,
      maxPx: (scale.toPercent(1440 - dur) / 100) * trackW,
      velocityPxPerSec: v,
      trackWidthPx: trackW,
      reducedMotion: prefersReducedMotion(),
    });
    return { handoff, projStart: quantize5(scale.toMinutes((handoff.projectedPx / trackW) * 100), dur) };
  };

  const getTrackMetrics = () => {
    const rect = trackRef.current?.getBoundingClientRect();
    const parsed = stageRef.current
      ? parseFloat(getComputedStyle(stageRef.current).getPropertyValue('--rink-track-inset'))
      : 28;
    return {
      left: rect?.left ?? 0,
      width: rect && rect.width > 0 ? rect.width : 1,
      insetPx: Number.isFinite(parsed) && parsed > 0 ? parsed : 28,
    };
  };

  useEffect(() => stopSpring, []);

  useLayoutEffect(() => {
    if (dragStateRef.current?.active) return;

    const p = physRef.current;
    const reset = p.day !== activeDay.dateKey || p.rest !== activeDay.isRestDay;
    p.day = activeDay.dateKey;
    p.rest = activeDay.isRestDay;

    if (activeDay.isRestDay || reset || isFullDay) {
      stopSpring();
      p.handoff = null;
      setIsGliding(false);
      if (!activeDay.isRestDay) applyVisualWindow(targetLeftPct, targetWidthPct);
      return;
    }

    const h = p.handoff;
    p.handoff = null;
    const prev = p.spring?.isActive() ? p.spring.getState() : p.vis;
    stopSpring();

    const fromL = h ? h.l : prev.l;
    const fromW = h ? h.w : prev.w;
    const vl = h ? h.vl : prev.vl;
    const vw = h ? 0 : prev.vw;

    applyVisualWindow(fromL, fromW, vl, vw);

    const ctrl = runWindowSpring({
      fromL,
      fromW,
      toL: targetLeftPct,
      toW: targetWidthPct,
      vl,
      vw,
      response: h ? h.r : JUMP_SPRING_RESPONSE_SEC,
      damping: h ? h.d : GENTLE_DAMPING_RATIO,
      reduced: prefersReducedMotion(),
      onUpdate: (s) => {
        const c = applyRubberbandBounds(
          s.l,
          0,
          Math.max(0, 100 - s.w),
          Math.max(2.5, Math.min(s.w, 3.8))
        );
        applyVisualWindow(c.value, s.w, s.vl, s.vw);
      },
      onComplete: () => {
        physRef.current.spring = null;
        setIsGliding(false);
      },
    });

    p.spring = ctrl.isActive() ? ctrl : null;
    setIsGliding(ctrl.isActive());
  }, [activeDay.dateKey, activeDay.isRestDay, isFullDay, releaseSeq, targetLeftPct, targetWidthPct]);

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

  const clientXToPercent = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return ((clientX - rect.left) / rect.width) * 100;
  };
  const clientXToMinutes = (clientX: number) => scale.toMinutes(clientXToPercent(clientX));

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const quantize5 = (raw: number, duration: number) =>
    clamp(Math.round(raw / 5) * 5, 0, 1440 - duration);

  const startPointerInteraction = (
    e: React.PointerEvent,
    mode: 'move' | 'resize-left' | 'resize-right' | 'scrub' | 'puck-or-move',
    puck?: LocalGameView
  ) => {
    if (activeDay.isRestDay) return;
    if (isFullDay && (mode === 'move' || mode === 'scrub')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();

    const isTouch = e.pointerType === 'touch';
    if (!isTouch) {
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or detached pointers may reject capture
      }
    }

    const p = physRef.current;
    const wasGliding = Boolean(p.spring?.isActive());
    if (p.spring) {
      stopSpring();
      setIsGliding(false);
    }
    p.handoff = null;
    setProjectionGhost();

    const m = getTrackMetrics();
    const initDur = windowDurationMin;
    const liveLeftPct = wasGliding ? p.vis.l : targetLeftPct;
    const caughtMin = wasGliding
      ? Math.max(0, Math.min(1440 - initDur, scale.toMinutes(Math.max(0, Math.min(100, liveLeftPct)))))
      : windowStartMin;

    let initStart = caughtMin;
    let initLeftPx = (liveLeftPct / 100) * m.width;
    let repStart: number | null = null;
    let repDur: number | null = null;

    if (mode === 'scrub') {
      initStart = Math.max(0, Math.min(1440 - initDur, clientXToMinutes(e.clientX) - initDur / 2));
      initLeftPx = (scale.toPercent(initStart) / 100) * m.width;
      if (!isTouch) {
        const q = quantize5(initStart, initDur);
        const lp = scale.toPercent(q);
        applyVisualWindow(lp, scale.toPercent(q + initDur) - lp);
        onDragChange(q, initDur);
        repStart = q;
        repDur = initDur;
      }
    } else if (wasGliding && !isTouch && (mode === 'move' || mode === 'puck-or-move')) {
      const q = quantize5(caughtMin, initDur);
      onDragChange(q, initDur);
      repStart = q;
      repDur = initDur;
    }

    p.vel.clear();
    if (mode === 'move' || mode === 'puck-or-move') p.vel.push(initLeftPx);

    dragStateRef.current = {
      mode,
      pid: e.pointerId,
      ptype: e.pointerType,
      ox: e.clientX,
      oy: e.clientY,
      grabPx: e.clientX - m.left - initLeftPx,
      initStart,
      initDur,
      rawStart: initStart,
      rawDur: initDur,
      visLeftPx: initLeftPx,
      repStart,
      repDur,
      movedPx: 0,
      axis: isTouch ? 'none' : 'horizontal',
      active: !isTouch && (mode === 'scrub' || wasGliding),
      caught: wasGliding,
      puck,
    };

    if (!isTouch && (mode === 'move' || mode === 'resize-left' || mode === 'resize-right')) {
      setActiveDragMode(mode);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragStateRef.current;
    if (!d || d.pid !== e.pointerId) return;

    const absX = Math.abs(e.clientX - d.ox);
    const absY = Math.abs(e.clientY - d.oy);

    if (d.ptype === 'touch' && d.axis === 'none') {
      if (absY >= 8 && absY > absX) {
        d.axis = 'vertical';
        dragStateRef.current = null;
        setActiveDragMode(null);
        setRubberbandEdge(null);
        setProjectionGhost();
        return;
      }
      if (absX < 6) return;
      d.axis = 'horizontal';
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or cancelled pointers may reject capture
      }
    }

    d.movedPx = Math.max(d.movedPx, absX);
    if ((d.mode === 'puck-or-move' || d.mode === 'scrub') && d.movedPx < 6) return;
    if (isFullDay && d.mode !== 'resize-left' && d.mode !== 'resize-right') return;

    d.active = true;
    setActiveDragMode(d.mode);

    const m = getTrackMetrics();
    let rawStart = d.initStart;
    let rawDur = d.initDur;

    if (d.mode === 'move' || d.mode === 'scrub' || d.mode === 'puck-or-move') {
      const maxLeftPx = (scale.toPercent(1440 - d.initDur) / 100) * m.width;
      const spanPct =
        scale.toPercent(Math.min(1440, d.rawStart + d.initDur)) - scale.toPercent(d.rawStart);
      const rubberDim = Math.max(22, Math.min(Math.max(24, (spanPct / 100) * m.width), m.insetPx * 1.25));
      const rb = applyRubberbandBounds(
        e.clientX - m.left - d.grabPx,
        0,
        maxLeftPx,
        rubberDim,
        DEFAULT_RUBBERBAND_CONSTANT
      );

      rawStart = Math.max(0, Math.min(1440 - d.initDur, scale.toMinutes((rb.clamped / m.width) * 100)));
      const visW = scale.toPercent(rawStart + d.initDur) - scale.toPercent(rawStart);
      d.visLeftPx = rb.value;
      d.rawStart = rawStart;
      d.rawDur = d.initDur;

      applyVisualWindow((rb.value / m.width) * 100, visW);
      setRubberbandEdge((prev) => (prev === rb.edge ? prev : rb.edge));

      if (d.mode === 'move' || d.mode === 'puck-or-move') {
        physRef.current.vel.push(rb.value);
        const v = physRef.current.vel.velocity();
        if (!rb.edge && Math.abs(v) > FLICK_VELOCITY_THRESHOLD_PX) {
          let { projStart: ghostStart } = projectMove(rb.value, d.initDur, v, m.width);
          if (
            activeDay.games.length > 0 &&
            getGamesInWindow(activeDay.games, ghostStart, d.initDur).length === 0
          ) {
            const last = activeDay.games[activeDay.games.length - 1];
            const target =
              ghostStart > last.localMinutesFromMidnight
                ? last
                : v < 0
                  ? [...activeDay.games].reverse().find((g) => g.localMinutesFromMidnight < ghostStart) ??
                    activeDay.games[0]
                  : activeDay.games.find((g) => g.localMinutesFromMidnight >= ghostStart) ?? last;
            ghostStart = centerWindowOnGame(target.localMinutesFromMidnight, d.initDur, target.game.durationMinutes);
          }
          setProjectionGhost(ghostStart, d.initDur, rawStart);
        } else {
          setProjectionGhost();
        }
      } else {
        setProjectionGhost();
      }
    } else {
      const dragEdge = (edgeMin: number) =>
        scale.toMinutes(scale.toPercent(edgeMin) + clientXToPercent(e.clientX) - clientXToPercent(d.ox));
      if (d.mode === 'resize-left') {
        const fixedEnd = d.initStart + d.initDur;
        rawStart = Math.max(0, Math.min(fixedEnd - MIN_DURATION, dragEdge(d.initStart)));
        rawDur = Math.max(MIN_DURATION, fixedEnd - rawStart);
      } else {
        const rawEnd = Math.max(d.initStart + MIN_DURATION, Math.min(1440, dragEdge(d.initStart + d.initDur)));
        rawDur = Math.max(MIN_DURATION, rawEnd - d.initStart);
      }
      d.rawStart = rawStart;
      d.rawDur = rawDur;
      const lp = scale.toPercent(rawStart);
      d.visLeftPx = (lp / 100) * m.width;
      applyVisualWindow(lp, scale.toPercent(rawStart + rawDur) - lp);
      setRubberbandEdge((prev) => (prev === null ? prev : null));
      setProjectionGhost();
    }

    const qDur =
      d.mode === 'resize-left' || d.mode === 'resize-right'
        ? Math.max(MIN_DURATION, Math.round(rawDur / 15) * 15)
        : d.initDur;
    const qStart = quantize5(rawStart, qDur);
    if (qStart !== d.repStart || qDur !== d.repDur) {
      d.repStart = qStart;
      d.repDur = qDur;
      onDragChange(qStart, qDur);
    }
  };

  const finishPointerInteraction = (e: React.PointerEvent) => {
    const d = dragStateRef.current;
    if (!d || d.pid !== e.pointerId) return;
    dragStateRef.current = null;
    setActiveDragMode(null);
    setRubberbandEdge(null);
    setProjectionGhost();

    if (d.axis === 'vertical') return;
    if (d.mode === 'puck-or-move' && d.movedPx < 6 && d.puck) {
      onSelectPuck(d.puck);
      return;
    }
    if (
      d.ptype === 'touch' &&
      !d.active &&
      !d.caught &&
      (d.mode === 'move' || d.mode === 'resize-left' || d.mode === 'resize-right')
    ) {
      return;
    }

    if (d.mode === 'move' || d.mode === 'puck-or-move') {
      const v = d.active ? physRef.current.vel.velocity() : 0;
      const { handoff, projStart } = projectMove(d.visLeftPx, d.initDur, v, getTrackMetrics().width);
      const last = activeDay.games[activeDay.games.length - 1];
      const dir: SnapDirection =
        handoff.isFlick &&
        last &&
        getGamesInWindow(activeDay.games, projStart, d.initDur).length === 0 &&
        (projStart > last.localMinutesFromMidnight ||
          (v < 0 && activeDay.games.some((g) => g.localMinutesFromMidnight < projStart)))
          ? 'backward'
          : 'forward';
      queueHandoff(handoff.velPct, handoff.damping, handoff.response);
      onDragCommit(projStart, d.initDur, dir);
      return;
    }

    const finalDur =
      d.mode === 'resize-left' || d.mode === 'resize-right'
        ? Math.max(MIN_DURATION, Math.round(d.rawDur / 15) * 15)
        : d.initDur;
    queueHandoff();
    onDragCommit(quantize5(d.rawStart, finalDur), finalDur);
  };

  const cancelPointerInteraction = (e: React.PointerEvent) => {
    const d = dragStateRef.current;
    if (!d || d.pid !== e.pointerId) return;
    dragStateRef.current = null;
    setActiveDragMode(null);
    setRubberbandEdge(null);
    setProjectionGhost();
    if (d.active) {
      queueHandoff();
      onDragCancel?.();
    }
  };

  const dragListeners = {
    onPointerMove: handlePointerMove,
    onPointerUp: finishPointerInteraction,
    onPointerCancel: cancelPointerInteraction,
  };

  const handleSledKeyDown = (e: React.KeyboardEvent) => {
    if (['ArrowLeft', 'ArrowRight', '[', ']'].includes(e.key)) setIsKeyAdjusting(true);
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

  const showEdgeTimes = activeDragMode !== null || isKeyAdjusting;

  const matchingGames = getGamesInWindow(
    activeDay.games,
    windowStartMin,
    windowDurationMin
  );
  const matchingIds = new Set(matchingGames.map((g) => g.game.id));
  const matchingCount = matchingGames.length;
  const totalGames = activeDay.games.length;

  // Pucks closer than this share too little width for their labels and 44px targets on phones,
  // so they alternate between two lanes there (see --lane in app.css).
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

  const isStaggered = puckStaggers.includes(1);
  const getLane = (index: number) =>
    isStaggered ? (puckStaggers[index] === 0 ? 'upper' : 'lower') : undefined;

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
    ? null
    : isFullDay
      ? `Every game on ${activeDay.shortLabel}`
      : 'Games you can watch start to finish';

  const isMagneticSnapFeedback = Boolean(snapMessage && snapKind === 'snap');
  const isInfoFeedback = Boolean(snapMessage && snapKind === 'info');
  const snapFeedbackState = isMagneticSnapFeedback
    ? 'true'
    : isInfoFeedback
      ? 'info'
      : 'false';

  return (
    <section className="rink-deck" aria-label="Interactive ice rink free-time window">
      <div className="rink-deck-header">
        <div className="rink-window-readout">
          <h2 className="rink-heading tabular" data-testid="window-readout">
            {windowHeading}
          </h2>
          {deckSubcopy && <p className="rink-range-detail">{deckSubcopy}</p>}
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

      <div ref={stageRef} className="rink-stage-outer">
        <div className="rink-boards-shell">
          <div
            className="rink-surface"
            data-testid="rink-surface"
            data-rest-day={activeDay.isRestDay ? 'true' : 'false'}
            onPointerDown={(e) => {
              if (activeDay.isRestDay) return;
              startPointerInteraction(e, 'scrub');
            }}
            {...dragListeners}
          >
            <div className="rink-ice-texture" aria-hidden="true" />

            {/* Authentic circular-geometry IIHF rink markings */}
            <div className="rink-markings" aria-hidden="true">
              {RINK_MARKING_CLASSES.map((cls) => (
                <div key={cls} className={cls} />
              ))}
            </div>

          {/* Goal light: marks that the window moved on its own */}
          {isSnapBloom && (
            <div key={snapCounter} className="goal-light-bloom" aria-hidden="true" />
          )}

          {/* Inset 24h track: prevents midnight/late-night clipping */}
          <div ref={trackRef} className="rink-track">
            {scale.foldEndMin > 0 && (
              <div
                className="rink-fold"
                data-testid="rink-fold"
                style={{ width: `calc(var(--rink-track-inset) + ${scale.toPercent(scale.foldEndMin)}%)` }}
                aria-hidden="true"
              >
                <span className="rink-fold-label">
                  Quiet until <span>{formatAxisHour(scale.foldEndMin / 60, clockFormat)}</span>
                </span>
              </div>
            )}

            {!activeDay.isRestDay && (
              <>
                <div
                  ref={frostLeftRef}
                  className="frost-mask frost-mask-left"
                  aria-hidden="true"
                />
                <div
                  ref={frostRightRef}
                  className="frost-mask frost-mask-right"
                  aria-hidden="true"
                />

                {/* Live projected landing preview while flicking */}
                <div
                  ref={projectionGhostRef}
                  className="projection-ghost"
                  data-testid="projection-ghost"
                  aria-hidden="true"
                />

                {/* Skate-carve fading trail when an empty window magnetically snaps */}
                {snapGhost && (
                  <div
                    key={snapGhost.id}
                    className="snap-ghost"
                    style={{
                      left: `${scale.toPercent(snapGhost.startMin)}%`,
                      width: `${
                        scale.toPercent(snapGhost.startMin + snapGhost.durationMin) -
                        scale.toPercent(snapGhost.startMin)
                      }%`,
                    }}
                    aria-hidden="true"
                  />
                )}

                {/* Draggable Swiss Rink Detent Window Sled */}
                <div
                  ref={sledRef}
                  className="window-sled"
                  data-testid="window-sled"
                  data-snapped={isSnapBloom}
                  data-dragging={activeDragMode !== null ? 'true' : undefined}
                  data-gliding={isGliding ? 'true' : undefined}
                  data-rubberband={rubberbandEdge ?? undefined}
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
                  onPointerDown={(e) => startPointerInteraction(e, 'move')}
                  {...dragListeners}
                  onKeyDown={handleSledKeyDown}
                  onBlur={() => setIsKeyAdjusting(false)}
                />

              </>
            )}

            {/* Proportional 150-minute duration trails below puck markers */}
            {activeDay.games.map((gv, index) => {
              const endMin = gv.localMinutesFromMidnight + gv.game.durationMinutes;
              const startPercent = scale.toPercent(gv.localMinutesFromMidnight);
              const isClamped = endMin > FULL_DAY_MINUTES;
              const clampedWidth = scale.toPercent(endMin) - startPercent;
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
                  data-lane={getLane(index)}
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
              scale={scale}
              startGripPercent={isFullDay || activeDay.isRestDay ? null : targetLeftPct}
            />

            {/* Puck-drop markers on the ice (tap selects puck; drag slides window) */}
            {activeDay.games.map((gv, index) => {
              const pct = scale.toPercent(gv.localMinutesFromMidnight);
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
              const compactTime = formatCompactClock(
                gv.localMinutesFromMidnight,
                clockFormat
              );
              const iceLabel = getIcePuckLabel(gv.game);
              const [compactAway, compactHome] = getCompactIcePuckLabel(gv.game).split('/');
              const edgeAlign = pct < 4 ? 'left' : pct > 94 ? 'right' : undefined;

              return (
                <button
                  key={gv.game.id}
                  type="button"
                  className="puck-marker"
                  data-active={isActive}
                  data-medal={isMedal}
                  data-lane={getLane(index)}
                  data-nation-match={isNationMatch ? 'true' : undefined}
                  data-nation-dim={isNationDim ? 'true' : undefined}
                  data-game-id={gv.game.id}
                  style={{ left: `${pct}%` }}
                  aria-label={`Center window on ${gv.game.away.name} vs ${gv.game.home.name} at ${gv.localTimeLabel}`}
                  onPointerDown={(e) => startPointerInteraction(e, 'puck-or-move', gv)}
                  {...dragListeners}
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

          {/* Grips ride the rails (start on top, end on the bottom), clear of every puck and label */}
          {!activeDay.isRestDay && !isFullDay && (
            <div className="rink-rails" aria-hidden="true">
              {(
                [
                  ['resize-left', gripLeftRef, windowStartMin],
                  ['resize-right', gripRightRef, windowStartMin + windowDurationMin],
                ] as const
              ).map(([mode, gripRef, minute]) => (
                <div
                  key={mode}
                  ref={gripRef}
                  className="resize-grip"
                  data-testid={mode}
                  data-dragging={activeDragMode === mode ? 'true' : undefined}
                  onPointerDown={(e) => startPointerInteraction(e, mode)}
                  {...dragListeners}
                >
                  <span className="resize-grip-tab tabular" data-time={showEdgeTimes || undefined}>
                    {showEdgeTimes && formatMinutesAsClock(minute, clockFormat)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Hour axis at true mapped positions: denser labels on desktop, fewer below 640px */}
        {AXES.map(({ name, minGapPercent }) => (
          <div key={name} className={`rink-axis rink-axis-${name} tabular`} aria-hidden="true">
            {getAxisHours(scale, minGapPercent).map((hour) => (
              <span
                key={hour}
                className="rink-axis-tick"
                data-hour={hour}
                style={{ left: `${scale.toPercent(hour * 60)}%` }}
              >
                {formatAxisHour(hour, clockFormat)}
              </span>
            ))}
          </div>
        ))}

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
              <span>{snapMessage}</span>
            ) : null}
          </div>

          {canUndoSnap && onUndoSnap && (
            <button
              type="button"
              className="undo-snap-btn"
              data-testid="undo-snap-btn"
              aria-keyshortcuts="z"
              onClick={onUndoSnap}
            >
              Undo
              <span className="undo-key">(Z)</span>
            </button>
          )}
          {!activeDay.isRestDay && (
            <span className="sr-only" role="status" data-testid="fit-status">
              {`${matchingCount} of ${totalGames} ${totalGames === 1 ? 'game' : 'games'} ${
                matchingCount === 1 ? 'fits' : 'fit'
              } the window`}
            </span>
          )}
        </div>

        <div className="rink-quick-actions">
          <ShareMenu
            gameCount={matchingCount}
            onCopyLink={onCopyLink}
            onCopyPlan={onCopyPlan}
          />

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

          <button
            ref={helpBtnRef}
            type="button"
            className="ghost-action-btn"
            data-testid="rink-help-btn"
            aria-expanded={helpOpen}
            aria-controls={helpOpen ? 'rink-help-popover' : undefined}
            aria-label="Guide: how the schedule works"
            onClick={() => setHelpOpen((prev) => !prev)}
          >
            <HelpCircle size={14} aria-hidden="true" />
            <span>Guide</span>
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
          <ul className="help-legend">
            <li>
              <span className="legend-puck" data-kind="fit" aria-hidden="true" />
              Fits your window
            </li>
            <li>
              <span className="legend-puck" data-kind="miss" aria-hidden="true" />
              Doesn't fit
            </li>
            <li>
              <span className="legend-puck" data-kind="medal" aria-hidden="true" />
              Medal game
            </li>
            <li>
              <span className="legend-puck" data-kind="team" aria-hidden="true" />
              Highlighted team
            </li>
          </ul>
          <ul className="help-popover-list">
            <li>
              Drag the window to when you're free. The top grip changes the start, the bottom
              grip changes the end.
            </li>
            <li>
              Drop it where nothing fits and it moves to the next puck drop. Undo puts it back.
            </li>
            <li>
              Each bar is 2.5 hours, about one game. The hatched strip shortens the empty hours
              after midnight.
            </li>
            <li className="help-keys">
              <kbd>Left</kbd> <kbd>Right</kbd> move 15 min, 1 hour with <kbd>Shift</kbd>.{' '}
              <kbd>[</kbd> <kbd>]</kbd> resize. <kbd>Z</kbd> undoes. <kbd>?</kbd> opens this
              guide.
            </li>
          </ul>
        </div>
      )}
    </section>
  );
}

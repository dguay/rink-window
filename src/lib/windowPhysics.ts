/**
 * Velocity-projected ice window physics grounded in Apple WWDC 2018 Designing Fluid Interfaces:
 * 1:1 pointer tracking, progressive rubber-band board resistance, exponential momentum projection,
 * and interruptible velocity-handoff springs.
 */

export const DEFAULT_DECELERATION_RATE = 0.996;
export const DEFAULT_RUBBERBAND_CONSTANT = 0.55;
export const VELOCITY_WINDOW_MS = 90;
export const FLICK_VELOCITY_THRESHOLD_PX = 180;
export const MAX_HANDOFF_VELOCITY_PX = 4500;
export const RELEASE_SPRING_RESPONSE_SEC = 0.36;
export const JUMP_SPRING_RESPONSE_SEC = 0.32;
export const FLICK_DAMPING_RATIO = 0.8;
export const GENTLE_DAMPING_RATIO = 1.0;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Apple WWDC 2018 exponential momentum projection: (v / 1000) * d / (1 - d) */
export function appleProject(v: number, d = DEFAULT_DECELERATION_RATE): number {
  if (!Number.isFinite(v) || v === 0 || !Number.isFinite(d) || d <= 0 || d >= 1) return 0;
  return (v / 1000) * (d / (1 - d));
}

/** Apple WWDC progressive rubber-band resistance: (overshoot * dim * c) / (dim + c * |overshoot|) */
export function appleRubberband(
  overshoot: number,
  dim: number,
  c = DEFAULT_RUBBERBAND_CONSTANT
): number {
  if (!Number.isFinite(overshoot) || overshoot === 0 || !Number.isFinite(dim) || dim <= 0 || c <= 0) {
    return 0;
  }
  return (overshoot * dim * c) / (dim + c * Math.abs(overshoot));
}

export interface RubberbandResult {
  value: number;
  clamped: number;
  overshoot: number;
  edge: 'left' | 'right' | null;
}

export function applyRubberbandBounds(
  raw: number,
  min: number,
  max: number,
  dim: number,
  c = DEFAULT_RUBBERBAND_CONSTANT
): RubberbandResult {
  if (raw < min) {
    const overshoot = raw - min;
    return { value: min + appleRubberband(overshoot, dim, c), clamped: min, overshoot, edge: 'left' };
  }
  if (raw > max) {
    const overshoot = raw - max;
    return { value: max + appleRubberband(overshoot, dim, c), clamped: max, overshoot, edge: 'right' };
  }
  return { value: raw, clamped: raw, overshoot: 0, edge: null };
}

export interface VelocityTracker {
  push(val: number, timestamp?: number): void;
  velocity(now?: number): number;
  clear(): void;
}

/** Tracks recent horizontal samples (~90ms, max 6) and returns px/s (0 if paused before release). */
export function createVelocityTracker(clock: () => number = nowMs): VelocityTracker {
  const samples: Array<{ val: number; t: number }> = [];
  return {
    push(val, ts) {
      const t = ts ?? clock();
      samples.push({ val, t });
      while (samples.length > 6 || (samples.length > 2 && t - samples[0].t > VELOCITY_WINDOW_MS)) {
        samples.shift();
      }
    },
    velocity(now) {
      if (samples.length < 2) return 0;
      const first = samples[0];
      const last = samples[samples.length - 1];
      if ((now ?? clock()) - last.t > VELOCITY_WINDOW_MS) return 0;
      const dt = (last.t - first.t) / 1000;
      return dt < 0.004 ? 0 : (last.val - first.val) / dt;
    },
    clear() {
      samples.length = 0;
    },
  };
}

export interface ReleaseHandoffInput {
  currentPx: number;
  minPx: number;
  maxPx: number;
  velocityPxPerSec: number;
  trackWidthPx: number;
  reducedMotion: boolean;
  decelerationRate?: number;
}

export interface ReleaseHandoffResult {
  projectedPx: number;
  velPct: number;
  damping: number;
  response: number;
  isFlick: boolean;
}

export function computeReleaseHandoff(i: ReleaseHandoffInput): ReleaseHandoffResult {
  const base = clamp(i.currentPx, i.minPx, i.maxPx);
  const v = clamp(
    Number.isFinite(i.velocityPxPerSec) ? i.velocityPxPerSec : 0,
    -MAX_HANDOFF_VELOCITY_PX,
    MAX_HANDOFF_VELOCITY_PX
  );
  if (
    i.reducedMotion ||
    !Number.isFinite(i.trackWidthPx) ||
    i.trackWidthPx <= 0 ||
    (i.currentPx < i.minPx && v <= 0) ||
    (i.currentPx > i.maxPx && v >= 0)
  ) {
    return {
      projectedPx: base,
      velPct: 0,
      damping: GENTLE_DAMPING_RATIO,
      response: RELEASE_SPRING_RESPONSE_SEC,
      isFlick: false,
    };
  }
  const isFlick = Math.abs(v) > FLICK_VELOCITY_THRESHOLD_PX;
  return {
    projectedPx: clamp(base + appleProject(v, i.decelerationRate ?? DEFAULT_DECELERATION_RATE), i.minPx, i.maxPx),
    velPct: (v / i.trackWidthPx) * 100,
    damping: isFlick ? FLICK_DAMPING_RATIO : GENTLE_DAMPING_RATIO,
    response: RELEASE_SPRING_RESPONSE_SEC,
    isFlick,
  };
}

export interface Spring1DState {
  value: number;
  velocity: number;
}

/** 4-substep semi-implicit Euler Apple spring integrator (response in sec, dampingRatio). */
export function stepSpring(
  state: Spring1DState,
  target: number,
  dtSec: number,
  responseSec = RELEASE_SPRING_RESPONSE_SEC,
  dampingRatio = GENTLE_DAMPING_RATIO
): Spring1DState {
  const omega = (2 * Math.PI) / Math.max(0.05, responseSec);
  const k = omega * omega;
  const c = 2 * Math.max(0.1, dampingRatio) * omega;
  const h = clamp(dtSec, 0, 0.05) / 4;
  let { value: x, velocity: v } = state;
  for (let i = 0; i < 4; i += 1) {
    v += (-k * (x - target) - c * v) * h;
    x += v * h;
  }
  return { value: x, velocity: v };
}

export interface WindowSpringState {
  l: number;
  w: number;
  vl: number;
  vw: number;
}

export interface WindowSpringOptions {
  fromL: number;
  fromW: number;
  toL: number;
  toW: number;
  vl?: number;
  vw?: number;
  response?: number;
  damping?: number;
  reduced?: boolean;
  onUpdate: (state: WindowSpringState) => void;
  onComplete?: () => void;
}

export interface WindowSpringController {
  stop(): void;
  getState(): WindowSpringState;
  isActive(): boolean;
}

export function runWindowSpring(o: WindowSpringOptions): WindowSpringController {
  const resp = o.response ?? RELEASE_SPRING_RESPONSE_SEC;
  const damp = o.damping ?? GENTLE_DAMPING_RATIO;
  let s: WindowSpringState = { l: o.fromL, w: o.fromW, vl: o.vl ?? 0, vw: o.vw ?? 0 };
  const atRest = (cur: WindowSpringState) =>
    Math.abs(cur.l - o.toL) < 0.04 &&
    Math.abs(cur.w - o.toW) < 0.04 &&
    Math.abs(cur.vl) < 0.25 &&
    Math.abs(cur.vw) < 0.25;

  if (o.reduced || typeof requestAnimationFrame !== 'function' || atRest(s)) {
    s = { l: o.toL, w: o.toW, vl: 0, vw: 0 };
    o.onUpdate(s);
    o.onComplete?.();
    return { stop() {}, getState: () => ({ ...s }), isActive: () => false };
  }

  let active = true;
  let rafId: number | null = null;
  let lastT = nowMs();

  const tick = (now: number) => {
    if (!active) return;
    const dt = (now - lastT) / 1000;
    lastT = now;
    const nl = stepSpring({ value: s.l, velocity: s.vl }, o.toL, dt, resp, damp);
    const nw = stepSpring({ value: s.w, velocity: s.vw }, o.toW, dt, resp, Math.max(damp, 1));
    s = { l: nl.value, w: Math.max(0.5, nw.value), vl: nl.velocity, vw: nw.velocity };
    if (atRest(s)) {
      active = false;
      rafId = null;
      s = { l: o.toL, w: o.toW, vl: 0, vw: 0 };
      o.onUpdate(s);
      o.onComplete?.();
      return;
    }
    o.onUpdate(s);
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
  return {
    stop() {
      active = false;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      rafId = null;
    },
    getState: () => ({ ...s }),
    isActive: () => active,
  };
}

import { describe, expect, it } from 'vitest';
import {
  appleProject,
  appleRubberband,
  applyRubberbandBounds,
  computeReleaseHandoff,
  createVelocityTracker,
  DEFAULT_DECELERATION_RATE,
  FLICK_DAMPING_RATIO,
  GENTLE_DAMPING_RATIO,
  MAX_HANDOFF_VELOCITY_PX,
  RELEASE_SPRING_RESPONSE_SEC,
  runWindowSpring,
  stepSpring,
} from './windowPhysics';

describe('appleProject (WWDC exponential momentum projection)', () => {
  it('matches the exact Apple decay formula (v / 1000) * d / (1 - d)', () => {
    expect(appleProject(1000, 0.998)).toBeCloseTo(499, 6);
    expect(appleProject(1000, 0.996)).toBeCloseTo(249, 6);
    expect(appleProject(-800, 0.996)).toBeCloseTo(-199.2, 6);
  });

  it('preserves sign, scales linearly with velocity, and guards zero or non-finite inputs', () => {
    expect(appleProject(0)).toBe(0);
    expect(appleProject(Number.NaN)).toBe(0);
    expect(appleProject(Number.POSITIVE_INFINITY)).toBe(0);
    expect(appleProject(500, 1)).toBe(0);
    expect(appleProject(500, 0)).toBe(0);
    expect(appleProject(600)).toBeCloseTo(-appleProject(-600), 6);
    expect(appleProject(1200)).toBeCloseTo(2 * appleProject(600), 6);
  });
});

describe('appleRubberband & applyRubberbandBounds', () => {
  it('applies progressive symmetric resistance asymptotically bounded by dimension', () => {
    const dim = 100;
    const small = appleRubberband(10, dim, 0.55);
    const medium = appleRubberband(100, dim, 0.55);
    const huge = appleRubberband(10_000, dim, 0.55);

    expect(appleRubberband(0, dim)).toBe(0);
    expect(small).toBeCloseTo((10 * 100 * 0.55) / (100 + 5.5), 6);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(10 * 0.55);
    expect(medium).toBeGreaterThan(small);
    expect(huge).toBeGreaterThan(medium);
    expect(huge).toBeLessThan(dim);

    // Exact odd symmetry across left and right boards
    expect(appleRubberband(-60, dim)).toBeCloseTo(-appleRubberband(60, dim), 6);
  });

  it('passes through in-bounds positions untouched and resists both board edges', () => {
    const inside = applyRubberbandBounds(120, 0, 400, 40);
    expect(inside).toEqual({ value: 120, clamped: 120, overshoot: 0, edge: null });

    const left = applyRubberbandBounds(-80, 0, 400, 40);
    expect(left.edge).toBe('left');
    expect(left.clamped).toBe(0);
    expect(left.overshoot).toBe(-80);
    expect(left.value).toBeLessThan(0);
    expect(left.value).toBeGreaterThan(-40);

    const right = applyRubberbandBounds(480, 0, 400, 40);
    expect(right.edge).toBe('right');
    expect(right.clamped).toBe(400);
    expect(right.overshoot).toBe(80);
    expect(right.value).toBeGreaterThan(400);
    expect(right.value).toBeLessThan(440);
  });
});

describe('createVelocityTracker', () => {
  it('computes px/s over the rolling 90ms window and drops stale samples', () => {
    let clock = 1000;
    const tracker = createVelocityTracker(() => clock);

    tracker.push(100, clock);
    clock += 30;
    tracker.push(115, clock);
    clock += 30;
    tracker.push(145, clock);

    // 45px over 60ms = 750 px/s
    expect(tracker.velocity(clock)).toBeCloseTo(750, 4);

    // Pausing >90ms before lifting the finger zeros velocity so holding never flings
    clock += 110;
    expect(tracker.velocity(clock)).toBe(0);
  });

  it('evicts samples older than 90ms so late direction reversals dominate release velocity', () => {
    let clock = 0;
    const tracker = createVelocityTracker(() => clock);

    // Move right slowly, then whip back left in the last 60ms
    tracker.push(0, (clock = 0));
    tracker.push(100, (clock = 100));
    tracker.push(80, (clock = 130));
    tracker.push(40, (clock = 160));

    // Only samples within the last 90ms (t=100..160 -> -60px / 0.06s = -1000 px/s) remain
    expect(tracker.velocity(clock)).toBeCloseTo(-1000, 4);
  });
});

describe('computeReleaseHandoff (projection, clamping, damping, reduced motion)', () => {
  it('projects resting position and uses momentum damping on meaningful flicks', () => {
    const handoff = computeReleaseHandoff({
      currentPx: 200,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: 800,
      trackWidthPx: 800,
      reducedMotion: false,
      decelerationRate: DEFAULT_DECELERATION_RATE,
    });

    expect(handoff.isFlick).toBe(true);
    expect(handoff.damping).toBe(FLICK_DAMPING_RATIO);
    expect(handoff.response).toBe(RELEASE_SPRING_RESPONSE_SEC);
    expect(handoff.projectedPx).toBeCloseTo(200 + appleProject(800), 4);
    expect(handoff.velPct).toBeCloseTo(100, 4);
  });

  it('uses critical damping for gentle releases and clamps projected endpoints inside bounds', () => {
    const gentle = computeReleaseHandoff({
      currentPx: 200,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: 90,
      trackWidthPx: 800,
      reducedMotion: false,
    });
    expect(gentle.isFlick).toBe(false);
    expect(gentle.damping).toBe(GENTLE_DAMPING_RATIO);

    const clampedRight = computeReleaseHandoff({
      currentPx: 550,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: 3000,
      trackWidthPx: 800,
      reducedMotion: false,
    });
    expect(clampedRight.projectedPx).toBe(600);

    const clampedLeft = computeReleaseHandoff({
      currentPx: 30,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: -3000,
      trackWidthPx: 800,
      reducedMotion: false,
    });
    expect(clampedLeft.projectedPx).toBe(0);
  });

  it('rebounds cleanly with zero outward velocity when released past either board', () => {
    const leftBoard = computeReleaseHandoff({
      currentPx: -18,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: -400,
      trackWidthPx: 800,
      reducedMotion: false,
    });
    expect(leftBoard.projectedPx).toBe(0);
    expect(leftBoard.velPct).toBe(0);
    expect(leftBoard.damping).toBe(GENTLE_DAMPING_RATIO);

    const rightBoard = computeReleaseHandoff({
      currentPx: 618,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: 500,
      trackWidthPx: 800,
      reducedMotion: false,
    });
    expect(rightBoard.projectedPx).toBe(600);
    expect(rightBoard.velPct).toBe(0);
    expect(rightBoard.damping).toBe(GENTLE_DAMPING_RATIO);
  });

  it('caps extreme synthetic velocities and skips projection under prefers-reduced-motion', () => {
    const extreme = computeReleaseHandoff({
      currentPx: 100,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: 50_000,
      trackWidthPx: 1000,
      reducedMotion: false,
    });
    expect(extreme.velPct).toBeCloseTo(
      (MAX_HANDOFF_VELOCITY_PX / 1000) * 100,
      4
    );

    const reduced = computeReleaseHandoff({
      currentPx: 240,
      minPx: 0,
      maxPx: 600,
      velocityPxPerSec: 1200,
      trackWidthPx: 800,
      reducedMotion: true,
    });
    expect(reduced.projectedPx).toBe(240);
    expect(reduced.velPct).toBe(0);
    expect(reduced.damping).toBe(GENTLE_DAMPING_RATIO);
    expect(reduced.isFlick).toBe(false);
  });
});

describe('stepSpring & runWindowSpring', () => {
  it('carries initial release velocity into the glide and converges cleanly to the target', () => {
    let state = { value: 20, velocity: 120 };
    const target = 50;
    const first = stepSpring(state, target, 1 / 60, RELEASE_SPRING_RESPONSE_SEC, FLICK_DAMPING_RATIO);
    expect(first.value).toBeGreaterThan(20);
    expect(first.velocity).toBeGreaterThan(0);

    // Simulate 1.2s at 60fps: should settle accurately on target
    for (let i = 0; i < 72; i += 1) {
      state = stepSpring(state, target, 1 / 60, RELEASE_SPRING_RESPONSE_SEC, FLICK_DAMPING_RATIO);
    }
    expect(state.value).toBeCloseTo(target, 2);
    expect(Math.abs(state.velocity)).toBeLessThan(0.5);
  });

  it('critically damped spring (1.0) settles from rest without overshooting the target', () => {
    let state = { value: 10, velocity: 0 };
    const target = 60;
    let maxSeen = state.value;
    for (let i = 0; i < 90; i += 1) {
      state = stepSpring(state, target, 1 / 60, RELEASE_SPRING_RESPONSE_SEC, GENTLE_DAMPING_RATIO);
      maxSeen = Math.max(maxSeen, state.value);
    }
    expect(maxSeen).toBeLessThanOrEqual(target + 0.05);
    expect(state.value).toBeCloseTo(target, 2);
  });

  it('settles immediately with zero velocity when reducedMotion is enabled', () => {
    const updates: Array<{ l: number; w: number; vl: number; vw: number }> = [];
    let completed = false;
    const ctrl = runWindowSpring({
      fromL: 12,
      fromW: 24,
      toL: 58,
      toW: 24,
      vl: 140,
      reduced: true,
      onUpdate: (s) => updates.push(s),
      onComplete: () => {
        completed = true;
      },
    });
    expect(completed).toBe(true);
    expect(ctrl.isActive()).toBe(false);
    expect(updates).toEqual([{ l: 58, w: 24, vl: 0, vw: 0 }]);
  });
});

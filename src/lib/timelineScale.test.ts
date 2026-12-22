import { describe, expect, it } from 'vitest';
import { buildLocalTournamentDays } from './time';
import { createTimelineScale, getAxisHours, getDayTimelineScale } from './timelineScale';

function dayOf(timeZone: string, dateKey: string) {
  return buildLocalTournamentDays(timeZone).days.find((d) => d.dateKey === dateKey)!;
}

describe('timeline scale', () => {
  it('round-trips every minute and stays strictly increasing, folded or linear', () => {
    for (const foldEnd of [0, 360, 600, 960]) {
      const scale = createTimelineScale(foldEnd);
      expect(scale.toPercent(0)).toBe(0);
      expect(scale.toPercent(1440)).toBe(100);
      let previous = -1;
      for (let minute = 0; minute <= 1440; minute += 1) {
        const percent = scale.toPercent(minute);
        expect(percent).toBeGreaterThan(previous);
        expect(scale.toMinutes(percent)).toBeCloseTo(minute, 6);
        previous = percent;
      }
    }
  });

  it('clamps positions and minutes outside the day', () => {
    const scale = createTimelineScale(600);
    expect(scale.toPercent(-30)).toBe(0);
    expect(scale.toPercent(1500)).toBe(100);
    expect(scale.toMinutes(-5)).toBe(0);
    expect(scale.toMinutes(120)).toBe(1440);
  });

  it('is the plain 24-hour scale on days with an early game and on rest days', () => {
    for (const day of [dayOf('Europe/Stockholm', '2026-12-27'), dayOf('America/Edmonton', '2027-01-01')]) {
      const scale = getDayTimelineScale(day);
      expect(scale.foldEndMin).toBe(0);
      expect(scale.toPercent(795)).toBeCloseTo((795 / 1440) * 100, 6);
    }
  });

  it('folds the empty night so games and trails use most of the sheet', () => {
    const day = dayOf('America/Edmonton', '2026-12-26');
    const scale = getDayTimelineScale(day);
    expect(scale.foldEndMin).toBe(600);
    expect(scale.toPercent(600)).toBe(10);
    const last = day.games[day.games.length - 1].localMinutesFromMidnight + 150;
    const used = scale.toPercent(last) - scale.toPercent(day.games[0].localMinutesFromMidnight);
    expect(used).toBeGreaterThan(60);
    expect(used).toBeGreaterThan(((last - 720) / 1440) * 100 * 1.4);
  });

  it('never folds a game: every puck drop in every timezone sits at least an hour past the fold', () => {
    for (const tz of ['America/Edmonton', 'Pacific/Honolulu', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo']) {
      for (const day of buildLocalTournamentDays(tz).days) {
        const { foldEndMin } = getDayTimelineScale(day);
        for (const gv of day.games) {
          if (foldEndMin > 0) {
            expect(gv.localMinutesFromMidnight - foldEndMin).toBeGreaterThanOrEqual(60);
          }
        }
        expect(foldEndMin).toBeLessThanOrEqual(960);
      }
    }
  });
});

describe('axis hours', () => {
  it('labels the end of the fold where it fits, then regular hours', () => {
    expect(getAxisHours(createTimelineScale(600), 9)).toEqual([0, 10, 12, 14, 16, 18, 20, 22, 24]);
    expect(getAxisHours(createTimelineScale(600), 17)).toEqual([0, 12, 15, 18, 21, 24]);
  });

  it('keeps even hours on a linear day', () => {
    expect(getAxisHours(createTimelineScale(0), 9)).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24]);
    expect(getAxisHours(createTimelineScale(0), 17)).toEqual([0, 6, 12, 18, 24]);
  });

  it('keeps every pair of labels at least the minimum gap apart', () => {
    for (let foldEnd = 0; foldEnd <= 960; foldEnd += 120) {
      const scale = createTimelineScale(foldEnd);
      for (const gap of [9, 17]) {
        const percents = getAxisHours(scale, gap).map((h) => scale.toPercent(h * 60));
        for (let i = 1; i < percents.length; i += 1) {
          expect(percents[i] - percents[i - 1]).toBeGreaterThanOrEqual(gap);
        }
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { GAMES, TOURNAMENT_META } from './schedule';
import {
  buildLocalTournamentDays,
  getGamesInWindow,
  projectGameToTimeZone,
  resolveMagneticSnap,
} from '../lib/time';

describe('2027 IIHF World Juniors official 29-game schedule', () => {
  it('contains exactly 29 games numbered 1 through 29 in chronological order', () => {
    expect(GAMES).toHaveLength(29);
    GAMES.forEach((game, idx) => {
      expect(game.gameNumber).toBe(idx + 1);
      expect(game.id).toBe(`g${String(idx + 1).padStart(2, '0')}`);
      if (idx > 0) {
        expect(new Date(game.utcStart).getTime()).toBeGreaterThan(
          new Date(GAMES[idx - 1].utcStart).getTime()
        );
      }
    });
  });

  it('has exact venue split: 17 games in Edmonton (Rogers Place) and 12 in Red Deer (Centrium)', () => {
    const edmonton = GAMES.filter((g) => g.venue.id === 'edmonton');
    const redDeer = GAMES.filter((g) => g.venue.id === 'red-deer');
    expect(edmonton).toHaveLength(17);
    expect(redDeer).toHaveLength(12);
  });

  it('has complete round-robin pairings in Group A (10 games) and Group B (10 games) plus 9 playoff/relegation games', () => {
    const groupA = GAMES.filter((g) => g.group === 'Group A');
    const groupB = GAMES.filter((g) => g.group === 'Group B');
    const knockout = GAMES.filter((g) => g.group === null);

    expect(groupA).toHaveLength(10);
    expect(groupB).toHaveLength(10);
    expect(knockout).toHaveLength(9);

    const groupAPairs = new Set(
      groupA.map((g) => [g.away.code, g.home.code].sort().join('-'))
    );
    const groupBPairs = new Set(
      groupB.map((g) => [g.away.code, g.home.code].sort().join('-'))
    );
    expect(groupAPairs.size).toBe(10);
    expect(groupBPairs.size).toBe(10);

    expect(knockout.filter((g) => g.round === 'Relegation')).toHaveLength(1);
    expect(knockout.filter((g) => g.round === 'Quarterfinal')).toHaveLength(4);
    expect(knockout.filter((g) => g.round === 'Semifinal')).toHaveLength(2);
    expect(knockout.filter((g) => g.round === 'Bronze Medal')).toHaveLength(1);
    expect(knockout.filter((g) => g.round === 'Gold Medal')).toHaveLength(1);
  });

  it('has the five official January 2 matchups in their assigned slots', () => {
    expect(GAMES.slice(20, 25).map((game) => [
      game.gameNumber, game.away.code, game.home.code, game.utcStart, game.venue.id,
    ])).toEqual([
      [21, 'GER', 'NOR', '2027-01-02T16:00:00Z', 'edmonton'],
      [22, 'FIN', 'SUI', '2027-01-02T18:00:00Z', 'red-deer'],
      [23, 'CZE', 'SWE', '2027-01-02T20:30:00Z', 'edmonton'],
      [24, 'USA', 'LAT', '2027-01-02T23:00:00Z', 'red-deer'],
      [25, 'CAN', 'SVK', '2027-01-03T01:30:00Z', 'edmonton'],
    ]);
  });

  it('matches official America/Edmonton MDT (UTC-6) date and wall-clock time for every single game', () => {
    for (const game of GAMES) {
      const projected = projectGameToTimeZone(game, TOURNAMENT_META.arenaTimeZone);
      expect(projected.localDateKey).toBe(game.arenaDate);
      expect(`${projected.localTimeLabel} MDT`).toBe(game.arenaTimeLabel);
      expect(projected.crossesFromArenaDate).toBe(false);
    }
  });

  it('handles midnight timezone crossings accurately in UTC, Europe/Stockholm, and America/Toronto', () => {
    // Game 3: CAN vs SUI on Dec 26 5:00 PM MDT = Dec 26 23:00 UTC = Dec 27 00:00 CET = Dec 26 6:00 PM EST
    const g03 = GAMES[2];
    const utcView = projectGameToTimeZone(g03, 'UTC');
    expect(utcView.localDateKey).toBe('2026-12-26');
    expect(utcView.localMinutesFromMidnight).toBe(23 * 60);
    expect(utcView.crossesMidnightDuringGame).toBe(true);

    const stockholmView = projectGameToTimeZone(g03, 'Europe/Stockholm');
    expect(stockholmView.localDateKey).toBe('2026-12-27');
    expect(stockholmView.localMinutesFromMidnight).toBe(0);
    expect(stockholmView.crossesFromArenaDate).toBe(true);

    const torontoView = projectGameToTimeZone(g03, 'America/Toronto');
    expect(torontoView.localDateKey).toBe('2026-12-26');
    expect(torontoView.localTimeLabel).toBe('6:00 PM');
    expect(torontoView.crossesFromArenaDate).toBe(false);

    // Game 20: USA vs SWE on Dec 31 7:30 PM MDT = Jan 1, 2027 01:30 UTC (New Year crossing)
    const g20 = GAMES[19];
    const g20Utc = projectGameToTimeZone(g20, 'UTC');
    expect(g20Utc.localDateKey).toBe('2027-01-01');
    expect(g20Utc.localMinutesFromMidnight).toBe(90);
    expect(g20Utc.crossesFromArenaDate).toBe(true);

    // Game 4: USA vs GER on Dec 26 7:30 PM MDT = Dec 27 01:30 UTC = Dec 26 8:30 PM EST (ends 11:00 PM EST)
    const g04 = GAMES[3];
    const g04Utc = projectGameToTimeZone(g04, 'UTC');
    expect(g04Utc.localDateKey).toBe('2026-12-27');
    expect(g04Utc.crossesFromArenaDate).toBe(true);
  });

  it('reveals only games whose full 150-minute slot fits inside the window, including midnight-crossing rules', () => {
    const { days } = buildLocalTournamentDays('America/Edmonton');
    const openingDay = days.find((d) => d.dateKey === '2026-12-26')!;

    // Default 4h window (11:15 AM to 3:15 PM): G01 (12:00 PM to 2:30 PM) fits; G02 (2:30 PM to 5:00 PM) does NOT fit
    const default4h = getGamesInWindow(openingDay.games, 11 * 60 + 15, 240);
    expect(default4h.map((g) => g.game.id)).toEqual(['g01']);

    // Exact 2.5h (150m) boundary: 12:00 PM to 2:30 PM fits G01; 12:00 PM to 2:25 PM does not; 12:05 PM to 2:35 PM does not
    expect(getGamesInWindow(openingDay.games, 12 * 60, 150).map((g) => g.game.id)).toEqual(['g01']);
    expect(getGamesInWindow(openingDay.games, 12 * 60, 145)).toEqual([]);
    expect(getGamesInWindow(openingDay.games, 12 * 60 + 5, 150)).toEqual([]);

    // 6h window (11:15 AM to 5:15 PM): both G01 (12:00-2:30) and G02 (2:30-5:00) fit completely
    const sixHour = getGamesInWindow(openingDay.games, 11 * 60 + 15, 360);
    expect(sixHour.map((g) => g.game.id)).toEqual(['g01', 'g02']);

    // Midnight-crossing game in UTC: G03 starts 23:00 UTC Dec 26, finishes 01:30 UTC Dec 27
    const utcDays = buildLocalTournamentDays('UTC').days;
    const utcDec26 = utcDays.find((d) => d.dateKey === '2026-12-26')!;
    // Window ending before midnight (19:30 to 23:30) excludes 23:00 game that ends at 01:30
    expect(getGamesInWindow(utcDec26.games, 19 * 60 + 30, 240).map((g) => g.game.id)).not.toContain('g03');
    // Window running through midnight (20:00 to 24:00) includes late-night game G03
    expect(getGamesInWindow(utcDec26.games, 20 * 60, 240).map((g) => g.game.id)).toContain('g03');
  });

  it('magnetically snaps empty windows to the next scheduled game that fits, including 2.5h/3h slots and rest days', () => {
    const { days } = buildLocalTournamentDays('America/Edmonton');

    // Empty morning window on Boxing Day (8:00 AM to 11:00 AM, 3h) -> snaps to 12:00 PM CZE vs NOR and fits completely
    const morningSnap = resolveMagneticSnap(days, '2026-12-26', 8 * 60, 180);
    expect(morningSnap.snapped).toBe(true);
    expect(morningSnap.dayKey).toBe('2026-12-26');
    expect(morningSnap.targetGame?.game.id).toBe('g01');
    expect(morningSnap.crossedDay).toBe(false);
    const day0 = days.find((d) => d.dateKey === '2026-12-26')!;
    expect(
      getGamesInWindow(day0.games, morningSnap.windowStartMin, morningSnap.windowDurationMin)
        .map((g) => g.game.id)
    ).toEqual(['g01']);

    // Exact 2.5h (150m) snap from empty morning slot -> lands at 12:00 PM to 2:30 PM and fits G01
    const tightSnap = resolveMagneticSnap(days, '2026-12-26', 8 * 60, 150);
    expect(tightSnap.snapped).toBe(true);
    expect(tightSnap.windowStartMin).toBe(12 * 60);
    expect(
      getGamesInWindow(day0.games, tightSnap.windowStartMin, tightSnap.windowDurationMin)
        .map((g) => g.game.id)
    ).toEqual(['g01']);

    // Partial-overlap empty slot (11:00 AM to 2:00 PM, 3h: G01 ends 2:30 PM so doesn't fit) -> snaps cleanly onto G01
    const partialSnap = resolveMagneticSnap(days, '2026-12-26', 11 * 60, 180);
    expect(partialSnap.snapped).toBe(true);
    expect(partialSnap.targetGame?.game.id).toBe('g01');
    expect(
      getGamesInWindow(day0.games, partialSnap.windowStartMin, partialSnap.windowDurationMin)
        .map((g) => g.game.id)
    ).toEqual(['g01']);

    // Empty late night window on Dec 31 (9:00 PM to 11:30 PM, 2.5h) -> jumps across Jan 1 rest day to Jan 2 Relegation (10:00 AM)
    const restDayJump = resolveMagneticSnap(days, '2026-12-31', 21 * 60, 150);
    expect(restDayJump.snapped).toBe(true);
    expect(restDayJump.crossedDay).toBe(true);
    expect(restDayJump.dayKey).toBe('2027-01-02');
    expect(restDayJump.targetGame?.game.id).toBe('g21');
    const jan2 = days.find((d) => d.dateKey === '2027-01-02')!;
    expect(
      getGamesInWindow(jan2.games, restDayJump.windowStartMin, restDayJump.windowDurationMin)
        .map((g) => g.game.id)
    ).toEqual(['g21']);

    // Backward keyboard snap from empty gap between G01 and G02 at 4h (12:45 PM to 4:45 PM) returns cleanly to G01
    const back4h = resolveMagneticSnap(days, '2026-12-26', 12 * 60 + 45, 240, 'backward');
    expect(back4h.snapped).toBe(true);
    expect(back4h.targetGame?.game.id).toBe('g01');
    expect(
      getGamesInWindow(day0.games, back4h.windowStartMin, back4h.windowDurationMin)
        .map((g) => g.game.id)
    ).toEqual(['g01']);

    // Backward keyboard snap at 2.5h (2:15 PM to 4:45 PM, stepping left off G02) returns cleanly to G01
    const backTight = resolveMagneticSnap(days, '2026-12-26', 14 * 60 + 15, 150, 'backward');
    expect(backTight.snapped).toBe(true);
    expect(backTight.targetGame?.game.id).toBe('g01');
    expect(backTight.windowStartMin).toBe(12 * 60);

    // Backward keyboard snap across Jan 1 rest day (Jan 2 9:00 AM stepping left off G21) lands on Dec 31 G20
    const backRestDay = resolveMagneticSnap(days, '2027-01-02', 9 * 60, 180, 'backward');
    expect(backRestDay.snapped).toBe(true);
    expect(backRestDay.crossedDay).toBe(true);
    expect(backRestDay.dayKey).toBe('2026-12-31');
    expect(backRestDay.targetGame?.game.id).toBe('g20');
  });
});

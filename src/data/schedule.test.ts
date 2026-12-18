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

  it('magnetically snaps empty windows to the next scheduled puck drop, including across rest days', () => {
    const { days } = buildLocalTournamentDays('America/Edmonton');

    // Empty morning window on Boxing Day (8:00 AM to 11:00 AM) -> snaps to 12:00 PM CZE vs NOR
    const morningSnap = resolveMagneticSnap(days, '2026-12-26', 8 * 60, 180);
    expect(morningSnap.snapped).toBe(true);
    expect(morningSnap.dayKey).toBe('2026-12-26');
    expect(morningSnap.targetGame?.game.id).toBe('g01');
    expect(morningSnap.crossedDay).toBe(false);
    const day0 = days.find((d) => d.dateKey === '2026-12-26')!;
    expect(
      getGamesInWindow(day0.games, morningSnap.windowStartMin, morningSnap.windowDurationMin)
        .map((g) => g.game.id)
    ).toContain('g01');

    // Empty late night window on Dec 31 (9:00 PM to 11:30 PM) -> jumps across Jan 1 rest day to Jan 2 Relegation (10:00 AM)
    const restDayJump = resolveMagneticSnap(days, '2026-12-31', 21 * 60, 150);
    expect(restDayJump.snapped).toBe(true);
    expect(restDayJump.crossedDay).toBe(true);
    expect(restDayJump.dayKey).toBe('2027-01-02');
    expect(restDayJump.targetGame?.game.id).toBe('g21');
  });
});

import { describe, expect, it } from 'vitest';
import { GAMES, TOURNAMENT_META } from '../data/schedule';
import {
  buildLocalTournamentDays,
  formatFriendlyTimeZone,
  getGamesInWindow,
  projectGameToTimeZone,
} from './time';
import {
  formatGameSnippet,
  formatWindowSnippet,
  getGameMatchupDisplay,
  getGameMidnightCue,
} from './share';

const SHARE_URL =
  'https://worldjuniors.vercel.app/?tz=America%2FToronto&day=2026-12-26&start=720&duration=360';

describe('Plain-text watch-group schedule snippet formatting', () => {
  it('formats a single preliminary game in Edmonton without an arena-time reference and with zero em dashes or middle dots', () => {
    const g01 = projectGameToTimeZone(GAMES[0], TOURNAMENT_META.arenaTimeZone, '12h');
    const snippet = formatGameSnippet(g01, {
      visitorTimeZone: TOURNAMENT_META.arenaTimeZone,
      clockFormat: '12h',
      shareUrl: SHARE_URL,
    });

    expect(snippet).toContain('2027 World Juniors: Czechia vs Norway (Group B Preliminary, Game 1 of 29)');
    expect(snippet).toContain('Puck drop: Sat, Dec 26 at 12:00 PM MDT (ends ~2:30 PM MDT)');
    expect(snippet).toContain('Venue: Rogers Place, Edmonton');
    expect(snippet).toContain(`Schedule link: ${SHARE_URL}`);
    expect(snippet).not.toContain('Arena time:');
    expect(snippet).not.toContain('Note:');
    expect(snippet).not.toContain('—');
    expect(snippet).not.toContain('·');
  });

  it('includes arena-time reference, 24h clock format, and midnight-rollover cues for non-Edmonton viewers', () => {
    // G03 in Europe/Stockholm (24h): starts 00:00 CET Dec 27 (crossesFromArenaDate)
    const g03Stockholm = projectGameToTimeZone(GAMES[2], 'Europe/Stockholm', '24h');
    const stockholmSnippet = formatGameSnippet(g03Stockholm, {
      visitorTimeZone: 'Europe/Stockholm',
      clockFormat: '24h',
      shareUrl: SHARE_URL,
    });
    expect(stockholmSnippet).toContain('Canada vs Switzerland (Group B Preliminary, Game 3 of 29)');
    expect(stockholmSnippet).toContain('Puck drop: Sun, Dec 27 at 00:00 CET (ends ~02:30 CET)');
    expect(stockholmSnippet).toContain('Note: Next day for you: Sun, Dec 27');
    expect(stockholmSnippet).toContain('Arena time: Dec 26, 17:00 in Edmonton');
    expect(stockholmSnippet).toContain('Venue: Rogers Place, Edmonton');
    expect(stockholmSnippet).not.toContain('—');
    expect(stockholmSnippet).not.toContain('·');

    // G04 in America/Halifax (12h): starts 9:30 PM AST, ends exactly at midnight
    const g04Halifax = projectGameToTimeZone(GAMES[3], 'America/Halifax', '12h');
    const halifaxSnippet = formatGameSnippet(g04Halifax, {
      visitorTimeZone: 'America/Halifax',
      clockFormat: '12h',
      shareUrl: SHARE_URL,
    });
    expect(getGameMidnightCue(g04Halifax)).toBe('Ends at midnight');
    expect(halifaxSnippet).toContain('Note: Ends at midnight');
    expect(halifaxSnippet).toContain('Arena time: Dec 26, 7:30 PM in Red Deer');

    // G03 in UTC (24h): starts 23:00 UTC Dec 26, finishes past midnight at 01:30 UTC
    const g03Utc = projectGameToTimeZone(GAMES[2], 'UTC', '24h');
    const utcSnippet = formatGameSnippet(g03Utc, {
      visitorTimeZone: 'UTC',
      clockFormat: '24h',
      shareUrl: SHARE_URL,
    });
    expect(getGameMidnightCue(g03Utc)).toBe('Finishes past midnight');
    expect(utcSnippet).toContain('Puck drop: Sat, Dec 26 at 23:00 UTC (ends ~01:30 UTC)');
    expect(utcSnippet).toContain('Note: Finishes past midnight');
    expect(utcSnippet).toContain('Arena time: Dec 26, 17:00 in Edmonton');
  });

  it('formats TBD playoff, relegation, and medal games cleanly without duplicate labels or spoilers', () => {
    const g21 = projectGameToTimeZone(GAMES[20], 'America/Edmonton', '12h'); // Relegation
    const g22 = projectGameToTimeZone(GAMES[21], 'America/Edmonton', '12h'); // QF1
    const g26 = projectGameToTimeZone(GAMES[25], 'America/Toronto', '12h'); // SF1
    const g29 = projectGameToTimeZone(GAMES[28], 'America/Toronto', '12h'); // Gold

    const relSnippet = formatGameSnippet(g21, {
      visitorTimeZone: 'America/Edmonton',
      clockFormat: '12h',
      shareUrl: SHARE_URL,
    });
    expect(relSnippet).toContain('5th Group A vs 5th Group B (Relegation Game, Game 21 of 29)');
    expect(relSnippet).toContain('Bracket: Fifth in Group A vs fifth in Group B');

    const qfSnippet = formatGameSnippet(g22, {
      visitorTimeZone: 'America/Edmonton',
      clockFormat: '12h',
      shareUrl: SHARE_URL,
    });
    expect(qfSnippet).toContain('Quarterfinal 1 (Teams TBD) (Playoff, Game 22 of 29)');
    expect(qfSnippet).toContain('Bracket: Teams set after Dec 31 standings');
    expect(qfSnippet).not.toContain('Quarterfinal 1 vs Teams set');

    const sfSnippet = formatGameSnippet(g26, {
      visitorTimeZone: 'America/Toronto',
      clockFormat: '12h',
      shareUrl: SHARE_URL,
    });
    expect(sfSnippet).toContain('Semifinal 1 (Teams TBD) (Playoff, Game 26 of 29)');
    expect(sfSnippet).toContain('Bracket: Quarterfinal winners (reseeded Jan 2)');
    expect(sfSnippet).toContain('Arena time: Jan 4, 3:30 PM in Edmonton');

    const goldSnippet = formatGameSnippet(g29, {
      visitorTimeZone: 'America/Toronto',
      clockFormat: '12h',
      shareUrl: SHARE_URL,
    });
    expect(goldSnippet).toContain('Semifinal 1 Winner vs Semifinal 2 Winner (Gold Medal Game, Game 29 of 29)');
    expect(goldSnippet).toContain('Arena time: Jan 5, 7:30 PM in Edmonton');
    expect(goldSnippet).not.toContain('score');
  });

  it('formats a multi-game active window snippet with numbered games, timezone, arena ref, and share link', () => {
    const { days } = buildLocalTournamentDays('America/Toronto', '12h');
    const dec26 = days.find((d) => d.dateKey === '2026-12-26')!;
    // 1:00 PM to 7:00 PM EST fits G01 (1:00 PM - 3:30 PM EST) and G02 (3:30 PM - 6:00 PM EST)
    const matching = getGamesInWindow(dec26.games, 13 * 60, 360);
    expect(matching).toHaveLength(2);

    const snippet = formatWindowSnippet({
      day: dec26,
      games: matching,
      windowStartMin: 13 * 60,
      windowDurationMin: 360,
      visitorTimeZone: 'America/Toronto',
      friendlyTimeZoneName: formatFriendlyTimeZone('America/Toronto'),
      tzAbbr: 'EST',
      clockFormat: '12h',
      shareUrl: SHARE_URL,
      highlightedNationName: 'Sweden',
    });

    expect(snippet).toContain('2027 World Juniors Watch Plan: Sat, Dec 26');
    expect(snippet).toContain('Window: 1:00 PM to 7:00 PM (EST), Toronto (2 games), highlighted: Sweden');
    expect(snippet).toContain('1. 1:00 PM EST (ends ~3:30 PM EST): Czechia vs Norway (Group B Preliminary)');
    expect(snippet).toContain('   Arena time: Dec 26, 12:00 PM in Edmonton');
    expect(snippet).toContain('   Venue: Rogers Place, Edmonton');
    expect(snippet).toContain('2. 3:30 PM EST (ends ~6:00 PM EST): Sweden vs Finland (Group A Preliminary)');
    expect(snippet).toContain('   Arena time: Dec 26, 2:30 PM in Red Deer');
    expect(snippet).toContain('   Venue: Marchant Crane Centrium, Red Deer');
    expect(snippet).toContain(`Schedule link: ${SHARE_URL}`);
    expect(snippet).not.toContain('—');
    expect(snippet).not.toContain('·');
  });

  it('formats a multi-game Stockholm 24h full-day window with midnight cues and handles empty windows', () => {
    const { days } = buildLocalTournamentDays('Europe/Stockholm', '24h');
    const dec27 = days.find((d) => d.dateKey === '2026-12-27')!;

    const fullDaySnippet = formatWindowSnippet({
      day: dec27,
      games: dec27.games,
      windowStartMin: 0,
      windowDurationMin: 1440,
      visitorTimeZone: 'Europe/Stockholm',
      friendlyTimeZoneName: formatFriendlyTimeZone('Europe/Stockholm'),
      tzAbbr: 'CET',
      clockFormat: '24h',
      shareUrl: SHARE_URL,
    });

    expect(fullDaySnippet).toContain('Window: Full day (CET), Stockholm (4 games)');
    expect(fullDaySnippet).toContain('1. 00:00 CET (ends ~02:30 CET): Canada vs Switzerland (Group B Preliminary)');
    expect(fullDaySnippet).toContain('   Note: Next day for you: Sun, Dec 27');
    expect(fullDaySnippet).toContain('   Arena time: Dec 26, 17:00 in Edmonton');
    expect(fullDaySnippet).toContain('4. 21:30 CET (ends ~00:00 CET): Slovakia vs Sweden (Group A Preliminary)');
    expect(fullDaySnippet).toContain('   Note: Ends at midnight');
    expect(fullDaySnippet).toContain('   Arena time: Dec 27, 14:30 in Red Deer');

    const emptySnippet = formatWindowSnippet({
      day: dec27,
      games: [],
      windowStartMin: 360,
      windowDurationMin: 240,
      visitorTimeZone: 'Europe/Stockholm',
      friendlyTimeZoneName: formatFriendlyTimeZone('Europe/Stockholm'),
      tzAbbr: 'CET',
      clockFormat: '24h',
      shareUrl: SHARE_URL,
    });
    expect(emptySnippet).toContain('No scheduled games fit this window.');
    expect(emptySnippet).toContain(`Schedule link: ${SHARE_URL}`);
  });

  it('produces zero em dashes or middle dots across every one of the 29 games in 12h and 24h formats', () => {
    for (const tz of ['America/Edmonton', 'Europe/Stockholm', 'UTC'] as const) {
      for (const clock of ['12h', '24h'] as const) {
        const { days } = buildLocalTournamentDays(tz, clock);
        for (const day of days) {
          for (const gv of day.games) {
            const display = getGameMatchupDisplay(gv.game);
            expect(display.headline).not.toContain('—');
            expect(display.headline).not.toContain('·');
            const text = formatGameSnippet(gv, {
              visitorTimeZone: tz,
              clockFormat: clock,
              shareUrl: SHARE_URL,
            });
            expect(text).not.toContain('—');
            expect(text).not.toContain('·');
          }
        }
      }
    }
  });
});

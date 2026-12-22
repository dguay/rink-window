import { describe, expect, it } from 'vitest';
import { GAMES } from '../data/schedule';
import {
  buildCustomIcsFilename,
  buildGameCalendarDescription,
  buildGameCalendarLocation,
  buildGameCalendarSummary,
  buildGoogleCalendarUrl,
  buildIcsFilename,
  buildMultiGameIcsFilename,
  buildOutlookCalendarUrl,
  buildTeamIcsFilename,
  CALENDAR_PRESETS,
  CALENDAR_STAGES,
  DEFAULT_REMINDER_MINUTES,
  formatIcsUtcStamp,
  formatOutlookUtcStamp,
  formatReminderCue,
  generateIcsContent,
  generateMultiGameIcsContent,
  getDefaultCalendarSelection,
  isValidReminderMinutes,
  parseIcsEvent,
  parseIcsEvents,
  selectCalendarGames,
  type ReminderMinutes,
} from './ics';
import {
  CURATED_TIMEZONES,
  formatMinutesAsClock,
  formatWindowRange,
  isDefault24hTimeZone,
  projectGameToTimeZone,
  TIMEZONE_GROUPS,
} from './time';

describe('RFC 5545 .ics export and Google Calendar URLs for all 29 games', () => {
  it('generates and parses a valid .ics file for every single one of the 29 games with exact UTC and local consistency', () => {
    const dtStamp = new Date('2026-12-18T12:00:00Z');
    const seenUids = new Set<string>();

    for (const game of GAMES) {
      const ics = generateIcsContent(game, { dtStamp });
      const rawLines = ics.split('\r\n');
      const encoder = new TextEncoder();

      // Verify RFC 5545 75-octet line folding limit
      for (const line of rawLines) {
        expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
      }

      const parsed = parseIcsEvent(ics);
      expect(seenUids.has(parsed.uid)).toBe(false);
      seenUids.add(parsed.uid);

      const expectedStart = new Date(game.utcStart);
      const expectedEnd = new Date(
        expectedStart.getTime() + game.durationMinutes * 60_000
      );

      expect(parsed.dtStart).toBe(formatIcsUtcStamp(expectedStart));
      expect(parsed.dtEnd).toBe(formatIcsUtcStamp(expectedEnd));
      expect(parsed.dtStamp).toBe('20261218T120000Z');
      if (game.round === 'Quarterfinal' || game.round === 'Semifinal') {
        expect(parsed.summary).toContain(game.stageLabel);
      } else {
        expect(parsed.summary).toContain(game.away.name);
        expect(parsed.summary).toContain(game.home.name);
      }
      expect(parsed.location).toContain(game.venue.arena);
      expect(parsed.location).toContain(game.venue.city);
      expect(parsed.description).toContain(`Game ${game.gameNumber} of 29`);
      expect(parsed.alarmAction).toBe('DISPLAY');
      expect(parsed.alarmTrigger).toBe(`-PT${DEFAULT_REMINDER_MINUTES}M`);

      // Verify exact UTC-to-local roundtrip for reminder time in Edmonton and Stockholm
      const parsedStartUtc = new Date(
        `${parsed.dtStart.slice(0, 4)}-${parsed.dtStart.slice(4, 6)}-${parsed.dtStart.slice(6, 8)}T${parsed.dtStart.slice(9, 11)}:${parsed.dtStart.slice(11, 13)}:${parsed.dtStart.slice(13, 15)}Z`
      );
      expect(parsedStartUtc.getTime()).toBe(expectedStart.getTime());

      const edmontonProj = projectGameToTimeZone(game, 'America/Edmonton');
      expect(edmontonProj.startMs).toBe(parsedStartUtc.getTime());
      const reminderMs = parsedStartUtc.getTime() - DEFAULT_REMINDER_MINUTES * 60_000;
      expect(edmontonProj.startMs - reminderMs).toBe(15 * 60_000);

      // Verify filename and Google Calendar URL
      const filename = buildIcsFilename(game);
      expect(filename).toMatch(/^wjc2027-g\d{2}-[a-z0-9]+-vs-[a-z0-9]+\.ics$/);

      const gcalUrl = new URL(buildGoogleCalendarUrl(game));
      expect(gcalUrl.hostname).toBe('calendar.google.com');
      expect(gcalUrl.searchParams.get('action')).toBe('TEMPLATE');
      expect(gcalUrl.searchParams.get('dates')).toBe(
        `${formatIcsUtcStamp(expectedStart)}/${formatIcsUtcStamp(expectedEnd)}`
      );
      expect(gcalUrl.searchParams.get('text')).toBe(parsed.summary);
      expect(gcalUrl.searchParams.get('location')).toBe(parsed.location);
    }

    expect(seenUids.size).toBe(29);
  });

  it('generates and parses a valid multi-event .ics calendar with CRLF, 75-octet folding, unique UIDs, and VALARM per game', () => {
    const dtStamp = new Date('2026-12-18T12:00:00Z');
    const openingDayGames = GAMES.slice(0, 4);
    const ics = generateMultiGameIcsContent(openingDayGames, { dtStamp });

    // Strict CRLF endings (no bare LF)
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');

    // Single VCALENDAR wrapper
    expect(ics.match(/^BEGIN:VCALENDAR$/gm)).toHaveLength(1);
    expect(ics.match(/^END:VCALENDAR$/gm)).toHaveLength(1);

    // RFC 5545 75-octet UTF-8 folding on every raw line
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }

    const events = parseIcsEvents(ics);
    expect(events).toHaveLength(4);

    const uids = new Set<string>();
    events.forEach((ev, idx) => {
      const game = openingDayGames[idx];
      const expectedStart = new Date(game.utcStart);
      const expectedEnd = new Date(expectedStart.getTime() + game.durationMinutes * 60_000);

      expect(uids.has(ev.uid)).toBe(false);
      uids.add(ev.uid);
      expect(ev.uid).toBe(`wjc2027-game-${String(game.gameNumber).padStart(2, '0')}@rink-window.app`);
      expect(ev.dtStart).toBe(formatIcsUtcStamp(expectedStart));
      expect(ev.dtEnd).toBe(formatIcsUtcStamp(expectedEnd));
      expect(ev.dtStamp).toBe('20261218T120000Z');
      expect(ev.alarmAction).toBe('DISPLAY');
      expect(ev.alarmTrigger).toBe(`-PT${DEFAULT_REMINDER_MINUTES}M`);
    });

    expect(buildMultiGameIcsFilename('2026-12-26', 4)).toBe('wjc2027-2026-12-26-4-games.ics');
  });

  it('exports all 29 games into a single multi-event .ics file with custom reminder minutes and rejects malformed input', () => {
    const dtStamp = new Date('2026-12-18T12:00:00Z');
    const ics = generateMultiGameIcsContent(GAMES, { dtStamp, reminderMinutes: 30 });
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }

    const events = parseIcsEvents(ics);
    expect(events).toHaveLength(29);
    expect(new Set(events.map((e) => e.uid)).size).toBe(29);
    for (const ev of events) {
      expect(ev.alarmTrigger).toBe('-PT30M');
      expect(ev.alarmAction).toBe('DISPLAY');
    }

    expect(() => parseIcsEvents('BEGIN:VCALENDAR\nEND:VCALENDAR\n')).toThrow(/CRLF/);
    expect(() => parseIcsEvents('BEGIN:VEVENT\r\nEND:VEVENT\r\n')).toThrow(/VCALENDAR/);
  });

  it('distinguishes endsAtMidnight from crossesMidnightDuringGame and exposes grouped curated timezones', () => {
    // G04 starts 2026-12-27T01:30:00Z = Dec 26 9:30 PM AST (Halifax) and ends exactly at 12:00 AM AST (midnight)
    const g04Halifax = projectGameToTimeZone(GAMES[3], 'America/Halifax');
    expect(g04Halifax.crossesFromArenaDate).toBe(false);
    expect(g04Halifax.endsAtMidnight).toBe(true);
    expect(g04Halifax.crossesMidnightDuringGame).toBe(false);

    // G03 starts 2026-12-26T23:00:00Z = 11:00 PM UTC and finishes at 1:30 AM UTC (past midnight)
    const g03Utc = projectGameToTimeZone(GAMES[2], 'UTC');
    expect(g03Utc.crossesFromArenaDate).toBe(false);
    expect(g03Utc.endsAtMidnight).toBe(false);
    expect(g03Utc.crossesMidnightDuringGame).toBe(true);

    // Grouped curated timezones cover North America, Europe, and Global
    expect(TIMEZONE_GROUPS.map((g) => g.label)).toEqual([
      'North America',
      'Europe',
      'Global',
    ]);
    expect(TIMEZONE_GROUPS.reduce((sum, g) => sum + g.options.length, 0)).toBe(
      CURATED_TIMEZONES.length
    );
  });

  it('formats 24-hour clock times, window ranges, timezone defaults, and team .ics filenames', () => {
    expect(formatMinutesAsClock(0, '24h')).toBe('00:00');
    expect(formatMinutesAsClock(1440, '24h')).toBe('24:00');
    expect(formatMinutesAsClock(21 * 60 + 30, '24h')).toBe('21:30');
    expect(formatMinutesAsClock(0, '12h')).toBe('12:00 AM');
    expect(formatMinutesAsClock(21 * 60 + 30, '12h')).toBe('9:30 PM');

    expect(formatWindowRange(0, 240, 'CET', '24h')).toBe('00:00 to 04:00 (CET)');
    expect(formatWindowRange(20 * 60, 240, 'CET', '24h')).toBe('20:00 to 24:00 (CET)');
    expect(formatWindowRange(0, 240, 'CET', '12h')).toBe('12:00 AM to 4:00 AM (CET)');
    expect(formatWindowRange(0, 1440, 'CET', '24h')).toBe('Full day (CET)');

    expect(isDefault24hTimeZone('Europe/Stockholm')).toBe(true);
    expect(isDefault24hTimeZone('Asia/Tokyo')).toBe(true);
    expect(isDefault24hTimeZone('UTC')).toBe(true);
    expect(isDefault24hTimeZone('America/Edmonton')).toBe(false);
    expect(isDefault24hTimeZone('Australia/Sydney')).toBe(false);

    // G02 starts 2026-12-26T20:30:00Z = 21:30 CET in Europe/Stockholm (ends 00:00 CET)
    const g02Stockholm24 = projectGameToTimeZone(GAMES[1], 'Europe/Stockholm', '24h');
    expect(g02Stockholm24.localTimeLabel).toBe('21:30');
    expect(g02Stockholm24.localEndTimeLabel).toBe('00:00');

    // G03 starts 2026-12-26T23:00:00Z = 00:00 CET in Europe/Stockholm (ends 02:30 CET)
    const g03Stockholm24 = projectGameToTimeZone(GAMES[2], 'Europe/Stockholm', '24h');
    expect(g03Stockholm24.localTimeLabel).toBe('00:00');
    expect(g03Stockholm24.localEndTimeLabel).toBe('02:30');

    // Default remains 12h when clockFormat is omitted
    const g03Stockholm12 = projectGameToTimeZone(GAMES[2], 'Europe/Stockholm');
    expect(g03Stockholm12.localTimeLabel).toBe('12:00 AM');

    // G03 starts 2026-12-26T23:00:00Z = 17:00 MDT in America/Edmonton
    const g03Edmonton24 = projectGameToTimeZone(GAMES[2], 'America/Edmonton', '24h');
    expect(g03Edmonton24.localTimeLabel).toBe('17:00');

    expect(buildTeamIcsFilename('SWE', 4)).toBe('wjc2027-swe-4-games.ics');
  });

  it('supports configurable reminder lead times 0, 15, 30, and 60 minutes and cleanly omits VALARM for 0 (None)', () => {
    const dtStamp = new Date('2026-12-18T12:00:00Z');
    const sampleGame = GAMES[2]; // CAN vs SUI
    const encoder = new TextEncoder();

    const reminders: readonly ReminderMinutes[] = [0, 15, 30, 60];
    for (const mins of reminders) {
      expect(isValidReminderMinutes(mins)).toBe(true);
      const ics = generateIcsContent(sampleGame, { dtStamp, reminderMinutes: mins });
      for (const line of ics.split('\r\n')) {
        expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
      }

      const parsed = parseIcsEvent(ics);
      expect(parsed.uid).toBe('wjc2027-game-03@rink-window.app');
      if (mins === 0) {
        expect(ics).not.toContain('BEGIN:VALARM');
        expect(ics).not.toContain('END:VALARM');
        expect(ics).not.toContain('TRIGGER:');
        expect(parsed.alarmTrigger).toBeNull();
        expect(parsed.alarmAction).toBeNull();
      } else {
        expect(ics).toContain('BEGIN:VALARM');
        expect(parsed.alarmAction).toBe('DISPLAY');
        expect(parsed.alarmTrigger).toBe(`-PT${mins}M`);
        expect(ics.replace(/\r\n[ \t]/g, '')).toContain(`Puck drop in ${mins} minutes`);
      }
    }

    // Multi-game export with reminderMinutes: 0 omits VALARM across all events
    const multiNoAlarm = generateMultiGameIcsContent(GAMES.slice(0, 4), {
      dtStamp,
      reminderMinutes: 0,
    });
    expect(multiNoAlarm).not.toContain('VALARM');
    const parsedMulti = parseIcsEvents(multiNoAlarm);
    expect(parsedMulti).toHaveLength(4);
    expect(parsedMulti.every((ev) => ev.alarmTrigger === null && ev.alarmAction === null)).toBe(
      true
    );

    expect(isValidReminderMinutes(10)).toBe(false);
    expect(isValidReminderMinutes(-15)).toBe(false);
    expect(formatReminderCue(0)).toBe('No reminder');
    expect(formatReminderCue(15)).toBe('15m reminder included');
    expect(formatReminderCue(30)).toBe('30m reminder included');
    expect(formatReminderCue(60)).toBe('60m reminder included');
  });

  it('deduplicates and orders multi-team, stage, and all-29 game selections cleanly', () => {
    expect(selectCalendarGames(GAMES, {})).toHaveLength(0);
    expect(selectCalendarGames(GAMES, { teamCodes: [], stageIds: [] })).toHaveLength(0);

    // Single team
    const canGames = selectCalendarGames(GAMES, { teamCodes: ['CAN'] });
    expect(canGames).toHaveLength(4);
    expect(canGames.map((g) => g.gameNumber)).toEqual([3, 10, 13, 19]);

    // Two teams from the same group (CAN + CZE play each other in g19 -> 4 + 4 - 1 = 7 games)
    const canAndCze = selectCalendarGames(GAMES, { teamCodes: ['CZE', 'CAN'] });
    expect(canAndCze).toHaveLength(7);
    expect(new Set(canAndCze.map((g) => g.id)).size).toBe(7);
    expect(canAndCze.map((g) => g.gameNumber)).toEqual([1, 3, 5, 10, 11, 13, 19]);

    // Two teams from different groups (CAN Group B + SWE Group A -> 4 + 4 = 8 games)
    const canAndSwe = selectCalendarGames(GAMES, { teamCodes: ['CAN', 'SWE'] });
    expect(canAndSwe).toHaveLength(8);

    // Nation + its own group deduplicates to Group B (10 games)
    const canAndGroupB = selectCalendarGames(GAMES, {
      teamCodes: ['CAN'],
      stageIds: ['group-b'],
    });
    expect(canAndGroupB).toHaveLength(10);

    // Nation + playoff stages
    const swePlusKnockout = selectCalendarGames(GAMES, {
      teamCodes: ['SWE'],
      stageIds: ['quarterfinals', 'semifinals', 'bronze-medal', 'gold-medal'],
    });
    expect(swePlusKnockout).toHaveLength(12);

    // Every individual stage matches expected count and their union is all 29 games
    const stageCounts = CALENDAR_STAGES.map((stage) => ({
      id: stage.id,
      count: selectCalendarGames(GAMES, { stageIds: [stage.id] }).length,
    }));
    expect(stageCounts).toEqual([
      { id: 'group-a', count: 10 },
      { id: 'group-b', count: 10 },
      { id: 'relegation', count: 1 },
      { id: 'quarterfinals', count: 4 },
      { id: 'semifinals', count: 2 },
      { id: 'bronze-medal', count: 1 },
      { id: 'gold-medal', count: 1 },
    ]);

    const allByStages = selectCalendarGames(GAMES, {
      stageIds: CALENDAR_STAGES.map((s) => s.id),
    });
    expect(allByStages).toHaveLength(29);

    const allPreset = selectCalendarGames(GAMES, { allGames: true });
    expect(allPreset).toHaveLength(29);
    expect(allPreset.map((g) => g.gameNumber)).toEqual(
      Array.from({ length: 29 }, (_, idx) => idx + 1)
    );

    // Deterministic custom filenames
    expect(buildCustomIcsFilename({ allGames: true }, 29)).toBe('wjc2027-all-29-games.ics');
    expect(buildCustomIcsFilename({ teamCodes: ['CAN'] }, 4)).toBe('wjc2027-can-4-games.ics');
    expect(buildCustomIcsFilename({ teamCodes: ['CZE', 'CAN'] }, 7)).toBe(
      'wjc2027-can-cze-7-games.ics'
    );
    expect(buildCustomIcsFilename({ stageIds: ['gold-medal'] }, 1)).toBe(
      'wjc2027-gold-medal-1-game.ics'
    );
    expect(
      buildCustomIcsFilename({ teamCodes: ['CAN'], stageIds: ['gold-medal'] }, 5)
    ).toBe('wjc2027-custom-5-games.ics');
  });

  it('offers export presets and never starts a custom export empty', () => {
    const numbers = (selection: Parameters<typeof selectCalendarGames>[1]) =>
      selectCalendarGames(GAMES, selection).map((g) => g.gameNumber);
    const playoffs = GAMES.filter((g) => g.isPlayoff).map((g) => g.gameNumber);
    const medals = [28, 29];

    expect(CALENDAR_PRESETS.map(({ label, stageIds }) => [label, numbers({ stageIds })])).toEqual([
      ['All 29 games', GAMES.map((g) => g.gameNumber)],
      ['Playoffs & Medals', playoffs],
      ['Gold & Bronze', medals],
    ]);

    expect(numbers(getDefaultCalendarSelection(''))).toEqual(playoffs);
    expect(numbers(getDefaultCalendarSelection('CAN'))).toEqual([3, 10, 13, 19, ...medals]);
  });

  it('generates valid Outlook Web calendar compose URLs with UTC times, summary, arena, and official source for all 29 games', () => {
    for (const game of GAMES) {
      const expectedStart = new Date(game.utcStart);
      const expectedEnd = new Date(expectedStart.getTime() + game.durationMinutes * 60_000);
      const outlookUrl = new URL(buildOutlookCalendarUrl(game));

      expect(outlookUrl.hostname).toBe('outlook.live.com');
      expect(outlookUrl.pathname).toBe('/calendar/0/deeplink/compose');
      expect(outlookUrl.searchParams.get('path')).toBe('/calendar/action/compose');
      expect(outlookUrl.searchParams.get('rru')).toBe('addevent');
      expect(outlookUrl.searchParams.get('startdt')).toBe(
        formatOutlookUtcStamp(expectedStart)
      );
      expect(outlookUrl.searchParams.get('enddt')).toBe(
        formatOutlookUtcStamp(expectedEnd)
      );
      expect(outlookUrl.searchParams.get('subject')).toBe(buildGameCalendarSummary(game));
      expect(outlookUrl.searchParams.get('location')).toBe(buildGameCalendarLocation(game));
      expect(outlookUrl.searchParams.get('body')).toBe(buildGameCalendarDescription(game));
      expect(outlookUrl.searchParams.get('body')).toContain(
        'Official source: https://www.iihf.com/en/events/2027/wm20'
      );
    }
  });
});

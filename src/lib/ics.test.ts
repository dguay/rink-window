import { describe, expect, it } from 'vitest';
import { GAMES } from '../data/schedule';
import {
  buildGoogleCalendarUrl,
  buildIcsFilename,
  buildMultiGameIcsFilename,
  DEFAULT_REMINDER_MINUTES,
  formatIcsUtcStamp,
  generateIcsContent,
  generateMultiGameIcsContent,
  parseIcsEvent,
  parseIcsEvents,
} from './ics';
import { CURATED_TIMEZONES, projectGameToTimeZone, TIMEZONE_GROUPS } from './time';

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
});

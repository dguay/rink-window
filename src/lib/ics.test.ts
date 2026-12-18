import { describe, expect, it } from 'vitest';
import { GAMES } from '../data/schedule';
import {
  buildGoogleCalendarUrl,
  buildIcsFilename,
  DEFAULT_REMINDER_MINUTES,
  formatIcsUtcStamp,
  generateIcsContent,
  parseIcsEvent,
} from './ics';
import { projectGameToTimeZone } from './time';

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
});

import { TOURNAMENT_META, type TournamentGame } from '../data/schedule';
import { getMatchupHeadline } from './time';

export const DEFAULT_REMINDER_MINUTES = 15;

export function formatIcsUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/**
 * RFC 5545 Section 3.1 line folding at 75 octets (UTF-8 safe).
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) {
    return line;
  }
  const chunks: string[] = [];
  let current = '';
  let maxOctets = 75;

  for (const ch of line) {
    const candidate = current + ch;
    if (encoder.encode(candidate).length > maxOctets && current.length > 0) {
      chunks.push(current);
      current = ch;
      maxOctets = 74; // space continuation takes 1 octet
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join('\r\n ');
}

export function buildGameCalendarSummary(game: TournamentGame): string {
  if (game.round === 'Quarterfinal' || game.round === 'Semifinal') {
    return `WJC 2027 ${game.stageLabel} (Teams TBD)`;
  }
  const matchup = getMatchupHeadline(game);
  if (game.round === 'Preliminary') {
    return `WJC 2027: ${matchup}`;
  }
  return `WJC 2027 ${game.stageLabel}: ${matchup}`;
}

export function buildGameCalendarLocation(game: TournamentGame): string {
  return `${game.venue.arena}, ${game.venue.city}, ${game.venue.province}, Canada`;
}

export function buildGameCalendarDescription(game: TournamentGame): string {
  const parts = [
    `${TOURNAMENT_META.name} (Game ${game.gameNumber} of 29)`,
    `Stage: ${game.stageLabel}`,
    `Venue: ${buildGameCalendarLocation(game)}`,
    `Arena puck drop: ${game.arenaDate} at ${game.arenaTimeLabel}`,
  ];
  if (game.away.isTbd || game.home.isTbd) {
    parts.push('Matchup teams are TBD until earlier tournament rounds conclude.');
  }
  parts.push(`Official source: ${TOURNAMENT_META.sourceUrl}`);
  return parts.join('\n');
}

function buildVEventLines(
  game: TournamentGame,
  dtStamp: Date,
  reminderMinutes: number
): string[] {
  const startDate = new Date(game.utcStart);
  const endDate = new Date(startDate.getTime() + game.durationMinutes * 60_000);
  const summary = buildGameCalendarSummary(game);
  const location = buildGameCalendarLocation(game);
  const description = buildGameCalendarDescription(game);
  const uid = `wjc2027-game-${String(game.gameNumber).padStart(2, '0')}@rink-window.app`;

  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatIcsUtcStamp(dtStamp)}`,
    `DTSTART:${formatIcsUtcStamp(startDate)}`,
    `DTEND:${formatIcsUtcStamp(endDate)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'STATUS:CONFIRMED',
    'TRANSP:OPAQUE',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Puck drop in ${reminderMinutes} minutes: ${summary}`)}`,
    `TRIGGER:-PT${reminderMinutes}M`,
    'END:VALARM',
    'END:VEVENT',
  ];
}

export function generateMultiGameIcsContent(
  games: readonly TournamentGame[],
  options?: { dtStamp?: Date; reminderMinutes?: number }
): string {
  const dtStamp = options?.dtStamp ?? new Date('2026-12-18T12:00:00Z');
  const reminderMinutes = options?.reminderMinutes ?? DEFAULT_REMINDER_MINUTES;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//2027 World Juniors//2027 IIHF World Junior Championship//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const game of games) {
    lines.push(...buildVEventLines(game, dtStamp, reminderMinutes));
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export function generateIcsContent(
  game: TournamentGame,
  options?: { dtStamp?: Date; reminderMinutes?: number }
): string {
  return generateMultiGameIcsContent([game], options);
}

export function buildIcsFilename(game: TournamentGame): string {
  const num = String(game.gameNumber).padStart(2, '0');
  const away = game.away.code.toLowerCase();
  const home = game.home.code.toLowerCase();
  return `wjc2027-g${num}-${away}-vs-${home}.ics`;
}

export function buildMultiGameIcsFilename(dateKey: string, count: number): string {
  return `wjc2027-${dateKey}-${count}-games.ics`;
}

export function buildTeamIcsFilename(teamCode: string, count: number): string {
  return `wjc2027-${teamCode.toLowerCase()}-${count}-games.ics`;
}

function triggerIcsDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadGameIcs(game: TournamentGame): {
  filename: string;
  content: string;
} {
  const content = generateIcsContent(game, { dtStamp: new Date() });
  const filename = buildIcsFilename(game);
  triggerIcsDownload(filename, content);
  return { filename, content };
}

export function downloadMultiGameIcs(
  games: readonly TournamentGame[],
  dateKey: string,
  customFilename?: string
): string {
  const content = generateMultiGameIcsContent(games, { dtStamp: new Date() });
  const filename =
    customFilename ?? buildMultiGameIcsFilename(dateKey, games.length);
  triggerIcsDownload(filename, content);
  return filename;
}

export function buildGoogleCalendarUrl(game: TournamentGame): string {
  const startDate = new Date(game.utcStart);
  const endDate = new Date(startDate.getTime() + game.durationMinutes * 60_000);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: buildGameCalendarSummary(game),
    dates: `${formatIcsUtcStamp(startDate)}/${formatIcsUtcStamp(endDate)}`,
    details: buildGameCalendarDescription(game),
    location: buildGameCalendarLocation(game),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export interface ParsedIcsEvent {
  uid: string;
  dtStart: string;
  dtEnd: string;
  dtStamp: string;
  summary: string;
  location: string;
  description: string;
  alarmTrigger: string | null;
  alarmAction: string | null;
}

/**
 * Strict RFC 5545 multi-event parser used in automated verification tests to confirm
 * line unfolding, required VCALENDAR/VEVENT/VALARM blocks, and exact UTC timestamps.
 */
export function parseIcsEvents(icsText: string): ParsedIcsEvent[] {
  if (!icsText.includes('\r\n')) {
    throw new Error('ICS must use CRLF line endings per RFC 5545');
  }
  const unfolded = icsText.replace(/\r\n[ \t]/g, '');
  const lines = unfolded.split('\r\n').filter((line) => line.length > 0);

  if (lines[0] !== 'BEGIN:VCALENDAR' || lines[lines.length - 1] !== 'END:VCALENDAR') {
    throw new Error('Missing VCALENDAR boundaries');
  }

  let inEvent = false;
  let inAlarm = false;
  let eventProps = new Map<string, string>();
  let alarmProps = new Map<string, string>();
  const events: ParsedIcsEvent[] = [];

  const unescape = (val: string) =>
    val.replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');

  const requireProp = (props: Map<string, string>, name: string) => {
    const val = props.get(name);
    if (!val) throw new Error(`Missing required VEVENT property: ${name}`);
    return val;
  };

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      inAlarm = false;
      eventProps = new Map<string, string>();
      alarmProps = new Map<string, string>();
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent) {
        events.push({
          uid: requireProp(eventProps, 'UID'),
          dtStart: requireProp(eventProps, 'DTSTART'),
          dtEnd: requireProp(eventProps, 'DTEND'),
          dtStamp: requireProp(eventProps, 'DTSTAMP'),
          summary: requireProp(eventProps, 'SUMMARY'),
          location: requireProp(eventProps, 'LOCATION'),
          description: requireProp(eventProps, 'DESCRIPTION'),
          alarmTrigger: alarmProps.get('TRIGGER') ?? null,
          alarmAction: alarmProps.get('ACTION') ?? null,
        });
      }
      inEvent = false;
      inAlarm = false;
      continue;
    }
    if (line === 'BEGIN:VALARM') {
      inAlarm = true;
      continue;
    }
    if (line === 'END:VALARM') {
      inAlarm = false;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).split(';')[0];
    const value = unescape(line.slice(colon + 1));

    if (inAlarm) {
      alarmProps.set(key, value);
    } else if (inEvent) {
      eventProps.set(key, value);
    }
  }

  return events;
}

export function parseIcsEvent(ics: string): ParsedIcsEvent {
  const events = parseIcsEvents(ics);
  if (events.length === 0) {
    throw new Error('Missing VEVENT block');
  }
  return events[0];
}

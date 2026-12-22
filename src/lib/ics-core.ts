import { TOURNAMENT_META, type TournamentGame } from '../data/schedule';
import { getMatchupHeadline } from './time';

export type ReminderMinutes = 0 | 15 | 30 | 60;

export const DEFAULT_REMINDER_MINUTES: ReminderMinutes = 15;
export const DEFAULT_STATIC_DTSTAMP_ISO = '2026-12-18T12:00:00Z';

export const REMINDER_OPTIONS: readonly { value: ReminderMinutes; label: string }[] = [
  { value: 0, label: 'None' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 60, label: '60m' },
];

export function isValidReminderMinutes(value: number): value is ReminderMinutes {
  return value === 0 || value === 15 || value === 30 || value === 60;
}

export function formatReminderCue(reminderMinutes: ReminderMinutes): string {
  return reminderMinutes === 0 ? 'No reminder' : `${reminderMinutes}m reminder included`;
}

export type CalendarStageId =
  | 'group-a'
  | 'group-b'
  | 'relegation'
  | 'quarterfinals'
  | 'semifinals'
  | 'bronze-medal'
  | 'gold-medal';

export interface CalendarStageDefinition {
  id: CalendarStageId;
  label: string;
}

export const CALENDAR_STAGES: readonly CalendarStageDefinition[] = [
  { id: 'group-a', label: 'Group A' },
  { id: 'group-b', label: 'Group B' },
  { id: 'relegation', label: 'Relegation' },
  { id: 'quarterfinals', label: 'Quarterfinals' },
  { id: 'semifinals', label: 'Semifinals' },
  { id: 'bronze-medal', label: 'Bronze Medal' },
  { id: 'gold-medal', label: 'Gold Medal' },
];

export interface CalendarSelection {
  teamCodes?: readonly string[];
  stageIds?: readonly CalendarStageId[];
  allGames?: boolean;
}

export interface CalendarPreset {
  id: 'all' | 'playoffs' | 'medals';
  label: string;
  stageIds: readonly CalendarStageId[];
}

const MEDAL_STAGE_IDS: readonly CalendarStageId[] = ['bronze-medal', 'gold-medal'];

/** Every game after the group stage. Relegation counts as a playoff game, as on its game card. */
const PLAYOFF_STAGE_IDS: readonly CalendarStageId[] = [
  'relegation',
  'quarterfinals',
  'semifinals',
  ...MEDAL_STAGE_IDS,
];

export const CALENDAR_PRESETS: readonly CalendarPreset[] = [
  { id: 'all', label: 'All 29 games', stageIds: CALENDAR_STAGES.map((stage) => stage.id) },
  { id: 'playoffs', label: 'Playoffs & Medals', stageIds: PLAYOFF_STAGE_IDS },
  { id: 'medals', label: 'Gold & Bronze', stageIds: MEDAL_STAGE_IDS },
];

/** What a custom export starts with: the highlighted nation plus the medal games, or the playoffs. */
export function getDefaultCalendarSelection(
  nationCode: string
): Required<Pick<CalendarSelection, 'teamCodes' | 'stageIds'>> {
  return nationCode
    ? { teamCodes: [nationCode], stageIds: MEDAL_STAGE_IDS }
    : { teamCodes: [], stageIds: PLAYOFF_STAGE_IDS };
}

export function matchesCalendarStage(
  game: TournamentGame,
  stageId: CalendarStageId
): boolean {
  switch (stageId) {
    case 'group-a':
      return game.round === 'Preliminary' && game.group === 'Group A';
    case 'group-b':
      return game.round === 'Preliminary' && game.group === 'Group B';
    case 'relegation':
      return game.round === 'Relegation';
    case 'quarterfinals':
      return game.round === 'Quarterfinal';
    case 'semifinals':
      return game.round === 'Semifinal';
    case 'bronze-medal':
      return game.round === 'Bronze Medal';
    case 'gold-medal':
      return game.round === 'Gold Medal';
  }
}

/**
 * Selects matching tournament games for any combination of nations, stages, or the
 * all-games preset, returning a deduplicated list ordered by official gameNumber.
 */
export function selectCalendarGames(
  games: readonly TournamentGame[],
  selection: CalendarSelection
): TournamentGame[] {
  const seen = new Set<string>();
  const matched: TournamentGame[] = [];

  if (selection.allGames) {
    for (const game of games) {
      if (!seen.has(game.id)) {
        seen.add(game.id);
        matched.push(game);
      }
    }
    return matched.sort((a, b) => a.gameNumber - b.gameNumber);
  }

  const teamSet = new Set(
    (selection.teamCodes ?? [])
      .map((code) => code.trim().toUpperCase())
      .filter((code) => code.length > 0)
  );
  const stageSet = new Set<CalendarStageId>(selection.stageIds ?? []);

  if (teamSet.size === 0 && stageSet.size === 0) {
    return [];
  }

  for (const game of games) {
    if (seen.has(game.id)) continue;
    const teamMatches =
      (!game.away.isTbd && teamSet.has(game.away.code)) ||
      (!game.home.isTbd && teamSet.has(game.home.code));
    let stageMatches = false;
    for (const stageId of stageSet) {
      if (matchesCalendarStage(game, stageId)) {
        stageMatches = true;
        break;
      }
    }
    if (teamMatches || stageMatches) {
      seen.add(game.id);
      matched.push(game);
    }
  }

  return matched.sort((a, b) => a.gameNumber - b.gameNumber);
}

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

export function buildGameEventUid(gameNumber: number): string {
  return `wjc2027-game-${String(gameNumber).padStart(2, '0')}@rink-window.app`;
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
  const uid = buildGameEventUid(game.gameNumber);

  const lines: string[] = [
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
  ];

  if (reminderMinutes > 0) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`Puck drop in ${reminderMinutes} minutes: ${summary}`)}`,
      `TRIGGER:-PT${reminderMinutes}M`,
      'END:VALARM'
    );
  }

  lines.push('END:VEVENT');
  return lines;
}

export interface GenerateIcsOptions {
  dtStamp?: Date;
  reminderMinutes?: number;
  calendarName?: string;
  calendarDescription?: string;
  refreshInterval?: string;
  calendarUrl?: string;
}

export function generateMultiGameIcsContent(
  games: readonly TournamentGame[],
  options?: GenerateIcsOptions
): string {
  const dtStamp = options?.dtStamp ?? new Date(DEFAULT_STATIC_DTSTAMP_ISO);
  const reminderMinutes = options?.reminderMinutes ?? DEFAULT_REMINDER_MINUTES;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//2027 World Juniors//2027 IIHF World Junior Championship//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  if (options?.calendarName) {
    const escapedName = escapeIcsText(options.calendarName);
    lines.push(`NAME:${escapedName}`);
    lines.push(`X-WR-CALNAME:${escapedName}`);
  }

  if (options?.calendarDescription) {
    const escapedDesc = escapeIcsText(options.calendarDescription);
    lines.push(`DESCRIPTION:${escapedDesc}`);
    lines.push(`X-WR-CALDESC:${escapedDesc}`);
  }

  if (options?.refreshInterval) {
    lines.push(`REFRESH-INTERVAL;VALUE=DURATION:${options.refreshInterval}`);
    lines.push(`X-PUBLISHED-TTL:${options.refreshInterval}`);
  }

  if (options?.calendarUrl) {
    lines.push(`URL:${options.calendarUrl}`);
  }

  for (const game of games) {
    lines.push(...buildVEventLines(game, dtStamp, reminderMinutes));
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export function generateIcsContent(
  game: TournamentGame,
  options?: GenerateIcsOptions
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

export function buildCustomIcsFilename(
  selection: CalendarSelection,
  count: number
): string {
  const unit = count === 1 ? 'game' : 'games';
  if (selection.allGames) {
    return `wjc2027-all-${count}-${unit}.ics`;
  }
  const teams = Array.from(
    new Set(
      (selection.teamCodes ?? [])
        .map((c) => c.trim().toLowerCase())
        .filter((c) => c.length > 0)
    )
  ).sort();
  const stages = Array.from(new Set(selection.stageIds ?? []));

  if (teams.length === 1 && stages.length === 0) {
    return buildTeamIcsFilename(teams[0], count);
  }
  if (teams.length === 0 && stages.length === 1) {
    return `wjc2027-${stages[0]}-${count}-${unit}.ics`;
  }
  if (teams.length > 1 && teams.length <= 3 && stages.length === 0) {
    return `wjc2027-${teams.join('-')}-${count}-${unit}.ics`;
  }
  return `wjc2027-custom-${count}-${unit}.ics`;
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

export function formatOutlookUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}Z`
  );
}

export function buildOutlookCalendarUrl(game: TournamentGame): string {
  const startDate = new Date(game.utcStart);
  const endDate = new Date(startDate.getTime() + game.durationMinutes * 60_000);
  const params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: buildGameCalendarSummary(game),
    startdt: formatOutlookUtcStamp(startDate),
    enddt: formatOutlookUtcStamp(endDate),
    location: buildGameCalendarLocation(game),
    body: buildGameCalendarDescription(game),
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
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

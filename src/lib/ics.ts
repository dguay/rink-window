import type { TournamentGame } from '../data/schedule';
import {
  buildIcsFilename,
  buildMultiGameIcsFilename,
  generateIcsContent,
  generateMultiGameIcsContent,
} from './ics-core';

export {
  buildGameCalendarDescription,
  buildGameCalendarLocation,
  buildGameCalendarSummary,
  buildGameEventUid,
  buildGoogleCalendarUrl,
  buildIcsFilename,
  buildMultiGameIcsFilename,
  buildTeamIcsFilename,
  DEFAULT_REMINDER_MINUTES,
  DEFAULT_STATIC_DTSTAMP_ISO,
  foldIcsLine,
  formatIcsUtcStamp,
  generateIcsContent,
  generateMultiGameIcsContent,
  parseIcsEvent,
  parseIcsEvents,
  type GenerateIcsOptions,
  type ParsedIcsEvent,
} from './ics-core';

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

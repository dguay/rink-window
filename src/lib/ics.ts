import type { TournamentGame } from '../data/schedule';
import {
  buildIcsFilename,
  buildMultiGameIcsFilename,
  generateIcsContent,
  generateMultiGameIcsContent,
  type ReminderMinutes,
} from './ics-core';

export {
  buildCustomIcsFilename,
  buildGameCalendarDescription,
  buildGameCalendarLocation,
  buildGameCalendarSummary,
  buildGameEventUid,
  buildGoogleCalendarUrl,
  buildIcsFilename,
  buildMultiGameIcsFilename,
  buildOutlookCalendarUrl,
  buildTeamIcsFilename,
  CALENDAR_PRESETS,
  CALENDAR_STAGES,
  DEFAULT_REMINDER_MINUTES,
  DEFAULT_STATIC_DTSTAMP_ISO,
  foldIcsLine,
  formatIcsUtcStamp,
  formatOutlookUtcStamp,
  formatReminderCue,
  generateIcsContent,
  generateMultiGameIcsContent,
  getDefaultCalendarSelection,
  isValidReminderMinutes,
  matchesCalendarStage,
  parseIcsEvent,
  parseIcsEvents,
  REMINDER_OPTIONS,
  selectCalendarGames,
  type CalendarPreset,
  type CalendarSelection,
  type CalendarStageDefinition,
  type CalendarStageId,
  type GenerateIcsOptions,
  type ParsedIcsEvent,
  type ReminderMinutes,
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

export function downloadGameIcs(
  game: TournamentGame,
  options?: { reminderMinutes?: ReminderMinutes }
): {
  filename: string;
  content: string;
} {
  const content = generateIcsContent(game, {
    dtStamp: new Date(),
    reminderMinutes: options?.reminderMinutes,
  });
  const filename = buildIcsFilename(game);
  triggerIcsDownload(filename, content);
  return { filename, content };
}

export function downloadMultiGameIcs(
  games: readonly TournamentGame[],
  dateKey: string,
  customFilename?: string,
  options?: { reminderMinutes?: ReminderMinutes }
): string {
  const content = generateMultiGameIcsContent(games, {
    dtStamp: new Date(),
    reminderMinutes: options?.reminderMinutes,
  });
  const filename =
    customFilename ?? buildMultiGameIcsFilename(dateKey, games.length);
  triggerIcsDownload(filename, content);
  return filename;
}

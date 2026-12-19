import { TOURNAMENT_META, type TournamentGame } from '../data/schedule';
import {
  formatArenaReference,
  formatWindowRange,
  type ClockFormat,
  type LocalGameView,
  type LocalTournamentDay,
} from './time';

export interface GameMatchupDisplay {
  headline: string;
  stage: string;
  bracketNote: string | null;
}

export function getGameMidnightCue(view: LocalGameView): string | null {
  if (view.crossesFromArenaDate) {
    return `Next day for you: ${view.localDayShort}`;
  }
  if (view.endsAtMidnight) {
    return 'Ends at midnight';
  }
  if (view.crossesMidnightDuringGame) {
    return 'Finishes past midnight';
  }
  return null;
}

export function getGameMatchupDisplay(game: TournamentGame): GameMatchupDisplay {
  if (game.round === 'Quarterfinal') {
    return {
      headline: `${game.stageLabel} (Teams TBD)`,
      stage: 'Playoff',
      bracketNote: 'Teams set after Dec 31 standings',
    };
  }
  if (game.round === 'Semifinal') {
    return {
      headline: `${game.stageLabel} (Teams TBD)`,
      stage: 'Playoff',
      bracketNote: 'Quarterfinal winners (reseeded Jan 2)',
    };
  }
  if (game.round === 'Relegation') {
    return {
      headline: `${game.away.name} vs ${game.home.name}`,
      stage: game.stageLabel,
      bracketNote:
        game.away.bracketNote ??
        'Fifth in Group A vs fifth in Group B (winner stays in Top Division)',
    };
  }
  return {
    headline: `${game.away.name} vs ${game.home.name}`,
    stage: game.stageLabel,
    bracketNote: null,
  };
}

export interface GameSnippetOptions {
  visitorTimeZone: string;
  clockFormat: ClockFormat;
  shareUrl: string;
}

export function formatGameSnippet(
  view: LocalGameView,
  options: GameSnippetOptions
): string {
  const { game } = view;
  const { visitorTimeZone, clockFormat, shareUrl } = options;
  const { headline, stage, bracketNote } = getGameMatchupDisplay(game);
  const midnightCue = getGameMidnightCue(view);
  const showArenaTimeRef = visitorTimeZone !== TOURNAMENT_META.arenaTimeZone;

  const lines: string[] = [
    `${TOURNAMENT_META.shortName}: ${headline} (${stage}, Game ${game.gameNumber} of 29)`,
    `Puck drop: ${view.localDayShort} at ${view.localTimeLabel} ${view.tzAbbr} (ends ~${view.localEndTimeLabel} ${view.tzAbbr})`,
  ];

  if (midnightCue) {
    lines.push(`Note: ${midnightCue}`);
  }
  if (bracketNote) {
    lines.push(`Bracket: ${bracketNote}`);
  }
  if (showArenaTimeRef) {
    lines.push(`Arena time: ${formatArenaReference(game, clockFormat)}`);
  }

  lines.push(`Venue: ${game.venue.arena}, ${game.venue.city}`);
  lines.push(`Schedule link: ${shareUrl}`);

  return lines.join('\n');
}

export interface WindowSnippetOptions {
  day: LocalTournamentDay;
  games: readonly LocalGameView[];
  windowStartMin: number;
  windowDurationMin: number;
  visitorTimeZone: string;
  friendlyTimeZoneName: string;
  tzAbbr: string;
  clockFormat: ClockFormat;
  shareUrl: string;
  highlightedNationName?: string;
}

export function formatWindowSnippet(options: WindowSnippetOptions): string {
  const {
    day,
    games,
    windowStartMin,
    windowDurationMin,
    visitorTimeZone,
    friendlyTimeZoneName,
    tzAbbr,
    clockFormat,
    shareUrl,
    highlightedNationName,
  } = options;

  const showArenaTimeRef = visitorTimeZone !== TOURNAMENT_META.arenaTimeZone;
  const countLabel = `${games.length} ${games.length === 1 ? 'game' : 'games'}`;
  const windowRange = formatWindowRange(
    windowStartMin,
    windowDurationMin,
    tzAbbr,
    clockFormat
  );

  const windowMetaParts = [
    `${windowRange}, ${friendlyTimeZoneName} (${countLabel})`,
  ];
  if (highlightedNationName) {
    windowMetaParts.push(`highlighted: ${highlightedNationName}`);
  }

  const lines: string[] = [
    `${TOURNAMENT_META.shortName} Watch Plan: ${day.shortLabel}`,
    `Window: ${windowMetaParts.join(', ')}`,
    '',
  ];

  if (games.length === 0) {
    lines.push('No scheduled games fit this window.');
    lines.push('');
  } else {
    games.forEach((gv, idx) => {
      const { headline, stage, bracketNote } = getGameMatchupDisplay(gv.game);
      const midnightCue = getGameMidnightCue(gv);
      lines.push(
        `${idx + 1}. ${gv.localTimeLabel} ${gv.tzAbbr} (ends ~${gv.localEndTimeLabel} ${gv.tzAbbr}): ${headline} (${stage})`
      );
      if (midnightCue) {
        lines.push(`   Note: ${midnightCue}`);
      }
      if (bracketNote) {
        lines.push(`   Bracket: ${bracketNote}`);
      }
      if (showArenaTimeRef) {
        lines.push(`   Arena time: ${formatArenaReference(gv.game, clockFormat)}`);
      }
      lines.push(`   Venue: ${gv.game.venue.arena}, ${gv.game.venue.city}`);
      lines.push('');
    });
  }

  lines.push(`Schedule link: ${shareUrl}`);

  return lines.join('\n');
}

export async function copyTextToClipboard(
  text: string
): Promise<'copied' | 'fallback'> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return 'fallback';
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'fallback';
  }
}

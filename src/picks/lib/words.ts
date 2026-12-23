import {
  GROUP_IDS,
  matchupAt,
  PLAYOFF_GAMES,
  summarize,
  teamName,
  winnerAt,
  type Picks,
  type PlayoffGame,
} from './bracket';

/** What each tap in a group decides, first to fourth. */
export const PLACE_QUESTIONS = [
  'Who finishes first?',
  'Who finishes second?',
  'Who finishes third?',
  'Who gets the last playoff spot?',
] as const;

export function gameTitle({ round, number, of }: PlayoffGame): string {
  switch (round) {
    case 'relegation':
      return 'Relegation game';
    case 'quarterfinal':
      return `Quarterfinal ${number} of ${of}`;
    case 'semifinal':
      return `Semifinal ${number} of ${of}`;
    case 'bronze':
      return 'Bronze medal game';
    case 'gold':
      return 'Gold medal game';
  }
}

export function gameQuestion({ round }: PlayoffGame): string {
  if (round === 'relegation') return 'Who stays up?';
  if (round === 'gold') return 'Who takes gold?';
  if (round === 'bronze') return 'Who takes bronze?';
  return 'Pick a winner';
}

export function ownerTitle(name: string): string {
  if (!name) return 'My picks';
  return `${name}${/s$/i.test(name) ? '’' : '’s'} picks`;
}

/** Everything in the picture as text: its alternative, and what a screen reader gets. */
export function describePicks(picks: Picks): string[] {
  const summary = summarize(picks);
  if (!summary) return [];
  const games = PLAYOFF_GAMES.map((game, index) => {
    const winner = winnerAt(picks, index)!;
    const loser = matchupAt(picks, index)!.find((code) => code !== winner)!;
    const verb = game.round === 'relegation' ? 'stays up over' : 'over';
    return `${gameTitle(game)}: ${teamName(winner)} ${verb} ${teamName(loser)}.`;
  });
  return [
    `Gold: ${teamName(summary.champion)}. Silver: ${teamName(summary.silver)}. Bronze: ${teamName(summary.bronze)}.`,
    ...games.reverse(),
    ...GROUP_IDS.map((id) => `Group ${id}: ${picks.order[id].map(teamName).join(', ')}.`),
  ];
}

export function shareText(picks: Picks): string {
  const { champion, silver, bronze } = summarize(picks)!;
  return `My 2027 World Juniors picks: ${teamName(champion)} gold, ${teamName(silver)} silver, ${teamName(bronze)} bronze. Who have you got?`;
}

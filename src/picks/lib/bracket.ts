import { GAMES, TEAMS } from '../../data/schedule';

/**
 * The tournament's playoff format as pure functions over one visitor's picks. Nothing here knows
 * or asks for a real outcome.
 */

export type GroupId = 'A' | 'B';
export const GROUP_IDS: readonly GroupId[] = ['A', 'B'];
export const GROUP_SIZE = 5;

/** Which side of a game the visitor picked: 0 is the first team listed, 1 the second. */
export type Side = 0 | 1;

export interface Picks {
  /** Team codes in predicted finishing order, best first. Shorter than five while in progress. */
  order: Record<GroupId, readonly string[]>;
  /** One pick per playoff game, in `PLAYOFF_GAMES` order. */
  sides: readonly Side[];
}

export const NO_PICKS: Picks = { order: { A: [], B: [] }, sides: [] };

/**
 * Seeding coming into the 2027 tournament (2026 finish, with promoted Norway last). It also drew
 * the groups, and it is the IIHF's last tie-breaker when semifinals are re-seeded. The ones before
 * it (points, goal difference, goals) cannot be known from a predicted order.
 */
const TOURNAMENT_SEEDS = ['SWE', 'CZE', 'CAN', 'FIN', 'USA', 'SUI', 'LAT', 'SVK', 'GER', 'NOR'];

export const GROUP_TEAMS: Record<GroupId, readonly string[]> = {
  A: teamsInGroup('Group A'),
  B: teamsInGroup('Group B'),
};

function teamsInGroup(group: string): string[] {
  const codes = new Set(
    GAMES.filter((game) => game.group === group).flatMap((game) => [game.away.code, game.home.code])
  );
  return TOURNAMENT_SEEDS.filter((code) => codes.has(code));
}

export function teamName(code: string): string {
  return TEAMS[code]?.name ?? code;
}

export type PlayoffRound = 'relegation' | 'quarterfinal' | 'semifinal' | 'bronze' | 'gold';

export interface PlayoffGame {
  round: PlayoffRound;
  /** Position within its round, from 1. */
  number: number;
  of: number;
}

export const PLAYOFF_GAMES: readonly PlayoffGame[] = [
  { round: 'relegation', number: 1, of: 1 },
  { round: 'quarterfinal', number: 1, of: 4 },
  { round: 'quarterfinal', number: 2, of: 4 },
  { round: 'quarterfinal', number: 3, of: 4 },
  { round: 'quarterfinal', number: 4, of: 4 },
  { round: 'semifinal', number: 1, of: 2 },
  { round: 'semifinal', number: 2, of: 2 },
  { round: 'bronze', number: 1, of: 1 },
  { round: 'gold', number: 1, of: 1 },
];

const FIRST_QUARTERFINAL = 1;
const FIRST_SEMIFINAL = 5;

/** `1A`, `4B`: where the visitor placed a team. */
export function placeOf(picks: Picks, code: string): string {
  const group = GROUP_IDS.find((id) => picks.order[id].includes(code));
  return group ? `${picks.order[group].indexOf(code) + 1}${group}` : '';
}

function semifinalRank(picks: Picks, code: string): number {
  return Number.parseInt(placeOf(picks, code), 10) * 100 + TOURNAMENT_SEEDS.indexOf(code);
}

export type Matchup = readonly [string, string];

/** The two teams of playoff game `index`, once the picks before it settle them. */
export function matchupAt(picks: Picks, index: number): Matchup | null {
  const { A, B } = picks.order;
  if (A.length < GROUP_SIZE || B.length < GROUP_SIZE || index > picks.sides.length) return null;
  switch (index) {
    case 0:
      return [A[4], B[4]];
    case 1:
      return [A[0], B[3]];
    case 2:
      return [A[1], B[2]];
    case 3:
      return [B[0], A[3]];
    case 4:
      return [B[1], A[2]];
    case 5:
    case 6: {
      const ranked = [0, 1, 2, 3]
        .map((i) => winnerAt(picks, FIRST_QUARTERFINAL + i)!)
        .sort((x, y) => semifinalRank(picks, x) - semifinalRank(picks, y));
      return index === 5 ? [ranked[0], ranked[3]] : [ranked[1], ranked[2]];
    }
    case 7:
      return [loserAt(picks, FIRST_SEMIFINAL)!, loserAt(picks, FIRST_SEMIFINAL + 1)!];
    case 8:
      return [winnerAt(picks, FIRST_SEMIFINAL)!, winnerAt(picks, FIRST_SEMIFINAL + 1)!];
    default:
      return null;
  }
}

export function winnerAt(picks: Picks, index: number): string | null {
  const side = picks.sides[index];
  return side === undefined ? null : (matchupAt(picks, index)?.[side] ?? null);
}

export function loserAt(picks: Picks, index: number): string | null {
  const side = picks.sides[index];
  return side === undefined ? null : (matchupAt(picks, index)?.[side === 0 ? 1 : 0] ?? null);
}

export type Step =
  | { kind: 'group'; group: GroupId }
  | { kind: 'game'; index: number; game: PlayoffGame; matchup: Matchup }
  | { kind: 'done' };

export const STEP_COUNT = GROUP_IDS.length + PLAYOFF_GAMES.length;

export function currentStep(picks: Picks): Step {
  for (const group of GROUP_IDS) {
    if (picks.order[group].length < GROUP_SIZE) return { kind: 'group', group };
  }
  const index = picks.sides.length;
  const matchup = matchupAt(picks, index);
  return matchup ? { kind: 'game', index, game: PLAYOFF_GAMES[index], matchup } : { kind: 'done' };
}

/** Steps finished so far, out of `STEP_COUNT`. */
export function stepsDone(picks: Picks): number {
  return GROUP_IDS.filter((id) => picks.order[id].length === GROUP_SIZE).length + picks.sides.length;
}

/** Places a team next in its group. The fourth tap also places the only team left. */
export function placeTeam(picks: Picks, group: GroupId, code: string): Picks {
  const order = picks.order[group];
  if (order.includes(code) || !GROUP_TEAMS[group].includes(code)) return picks;
  const next = [...order, code];
  if (next.length === GROUP_SIZE - 1) {
    next.push(...GROUP_TEAMS[group].filter((team) => !next.includes(team)));
  }
  return { order: { ...picks.order, [group]: next }, sides: [] };
}

export function pickSide(picks: Picks, side: Side): Picks {
  return currentStep(picks).kind === 'game' ? { ...picks, sides: [...picks.sides, side] } : picks;
}

/** Takes back the last tap, across steps. */
export function undo(picks: Picks): Picks {
  if (picks.sides.length > 0) return { ...picks, sides: picks.sides.slice(0, -1) };
  for (const group of [...GROUP_IDS].reverse()) {
    const order = picks.order[group];
    if (order.length === 0) continue;
    // A full group ends with one tap that placed two teams.
    const kept = order.length === GROUP_SIZE ? GROUP_SIZE - 2 : order.length - 1;
    return { order: { ...picks.order, [group]: order.slice(0, kept) }, sides: [] };
  }
  return picks;
}

export interface Bracket {
  champion: string;
  silver: string;
  bronze: string;
  fourth: string;
  relegated: string;
  quarterfinalists: readonly string[];
  semifinalists: readonly string[];
}

/** The headline picks of a finished run, or null while a step is open. */
export function summarize(picks: Picks): Bracket | null {
  if (currentStep(picks).kind !== 'done') return null;
  const { A, B } = picks.order;
  return {
    champion: winnerAt(picks, 8)!,
    silver: loserAt(picks, 8)!,
    bronze: winnerAt(picks, 7)!,
    fourth: loserAt(picks, 7)!,
    relegated: loserAt(picks, 0)!,
    quarterfinalists: [...A.slice(0, 4), ...B.slice(0, 4)],
    semifinalists: [0, 1, 2, 3].map((i) => winnerAt(picks, FIRST_QUARTERFINAL + i)!),
  };
}

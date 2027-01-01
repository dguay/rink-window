import type { TournamentGame } from '../data/schedule';

/**
 * DOM-free matchup copy shared by the app UI, share snippets, print sheet, and the build-time
 * pre-rendered schedule (`src/lib/prerender.ts`, which also runs inside the Vite config).
 */
export interface GameMatchupDisplay {
  headline: string;
  stage: string;
  bracketNote: string | null;
}

export function getGameMatchupDisplay(game: TournamentGame): GameMatchupDisplay {
  if (game.round === 'Quarterfinal' && (game.away.isTbd || game.home.isTbd)) {
    return {
      headline: `${game.stageLabel} (Teams TBD)`,
      stage: 'Playoff',
      bracketNote: 'Teams set after Dec 31 standings',
    };
  }
  if (game.round === 'Semifinal' && (game.away.isTbd || game.home.isTbd)) {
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
      bracketNote: game.away.isTbd || game.home.isTbd
        ? game.away.bracketNote ?? 'Fifth in Group A vs fifth in Group B (winner stays in Top Division)'
        : 'Winner stays in Top Division',
    };
  }
  return {
    headline: `${game.away.name} vs ${game.home.name}`,
    stage: game.stageLabel,
    bracketNote: null,
  };
}

import { useEffect, useRef, useState } from 'react';
import {
  GROUP_SIZE,
  GROUP_TEAMS,
  placeOf,
  type GroupId,
  type Matchup,
  type Picks,
  type PlayoffGame,
  type Side,
} from '../lib/bracket';
import { gameQuestion } from '../lib/words';
import { TeamBand } from './TeamBand';

const PLACES = ['First', 'Second', 'Third', 'Fourth', 'Fifth'];

/** Long enough to see the choice land, short enough to keep the pace of one tap per screen. */
function settleTime(): number {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 160 : 420;
}

/**
 * Shows a choice for a moment, then commits it. Further taps wait for the next screen, and an undo
 * in between (`picked` changes) drops the choice.
 */
function useSettle<T>(commit: (choice: T) => void, picked: number): [T | null, (choice: T) => void] {
  const [choice, setChoice] = useState<T | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    if (choice === null) return;
    const timer = window.setTimeout(() => {
      setChoice(null);
      commitRef.current(choice);
    }, settleTime());
    return () => window.clearTimeout(timer);
  }, [choice]);
  useEffect(() => setChoice(null), [picked]);
  return [choice, (next) => setChoice((current) => current ?? next)];
}

interface GroupStepProps {
  group: GroupId;
  order: readonly string[];
  onPlace: (code: string) => void;
}

export function GroupStep({ group, order, onPlace }: GroupStepProps) {
  // The fourth tap finishes the group, so it is held on screen with the fifth place filled in.
  const [last, setLast] = useSettle(onPlace, order.length);
  const shown = last
    ? [...order, last, ...GROUP_TEAMS[group].filter((c) => c !== last && !order.includes(c))]
    : order;
  return (
    <div className="team-stack" data-testid={`group-${group}`}>
      {GROUP_TEAMS[group].map((code) => {
        const index = shown.indexOf(code);
        return (
          <TeamBand
            key={code}
            code={code}
            place={index === -1 ? undefined : index + 1}
            state={index === -1 ? 'open' : 'placed'}
            onPick={() => (order.length === GROUP_SIZE - 2 ? setLast(code) : onPlace(code))}
          />
        );
      })}
    </div>
  );
}

interface GameStepProps {
  game: PlayoffGame;
  matchup: Matchup;
  picks: Picks;
  onPick: (side: Side) => void;
}

export function GameStep({ game, matchup, picks, onPick }: GameStepProps) {
  const [chosen, choose] = useSettle<Side>(onPick, picks.sides.length);
  return (
    <div className="team-duel" data-testid="duel" data-chosen={chosen ?? undefined}>
      {matchup.map((code, index) => {
        const place = placeOf(picks, code);
        return (
          <TeamBand
            key={code}
            code={code}
            note={`${PLACES[Number(place[0]) - 1]} in Group ${place[1]}`}
            state={chosen === null ? 'open' : chosen === index ? 'chosen' : 'passed'}
            onPick={() => choose(index as Side)}
          />
        );
      })}
      <p className="team-duel-puck" data-round={game.round} aria-hidden="true">
        {gameQuestion(game)}
      </p>
    </div>
  );
}

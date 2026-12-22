import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import {
  getNextPuckCountdown,
  projectGameToTimeZone,
  type ClockFormat,
  type LocalGameView,
} from '../lib/time';
import type { TournamentGame } from '../data/schedule';

interface NextPuckCountdownProps {
  timeZone: string;
  clockFormat: ClockFormat;
  /** Games that already fit the active window and are therefore listed below. */
  gamesInWindow: readonly LocalGameView[];
  onJumpToGame: (game: TournamentGame) => void;
}

export function NextPuckCountdown({
  timeZone,
  clockFormat,
  gamesInWindow,
  onJumpToGame,
}: NextPuckCountdownProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const countdown = useMemo(() => getNextPuckCountdown(nowMs), [nowMs]);

  useEffect(() => {
    if (!countdown) return;
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [countdown !== null]);

  const localGame = useMemo(() => {
    if (!countdown) return null;
    return projectGameToTimeZone(countdown.nextGame, timeZone, clockFormat);
  }, [clockFormat, countdown?.nextGame.id, timeZone]);

  if (!countdown || !localGame) {
    return null;
  }

  const alreadyFits = gamesInWindow.some((gv) => gv.game.id === countdown.nextGame.id);
  const whenLabel = `${localGame.localDayShort}, ${localGame.localTimeLabel} ${localGame.tzAbbr}`;
  // The accessible name drops the ticking seconds so a focused strip is not re-announced each second.
  const spokenCountdown = `${countdown.labelPrefix} ${countdown.formattedCountdown.replace(/ \d+s$/, '')}`;

  return (
    <button
      type="button"
      className="live-countdown"
      data-testid="live-countdown"
      data-phase={countdown.phase}
      data-next-game-id={countdown.nextGame.id}
      data-fits={alreadyFits ? 'true' : 'false'}
      aria-label={
        alreadyFits
          ? `${spokenCountdown}, in your window. Show game`
          : `${spokenCountdown}, ${countdown.matchupLabel}, ${whenLabel}. Jump to game`
      }
      onClick={() => onJumpToGame(countdown.nextGame)}
    >
      <span>
        {countdown.labelPrefix}
        <span className="live-countdown-timer tabular" data-testid="live-countdown-timer">
          {countdown.formattedCountdown}
        </span>
      </span>
      <span className="live-countdown-target">
        {alreadyFits ? (
          <span className="live-countdown-fits">In your window</span>
        ) : (
          <>
            <span className="live-countdown-matchup" data-testid="live-countdown-matchup">
              {countdown.matchupLabel}
            </span>
            <span className="live-countdown-when tabular">{whenLabel}</span>
          </>
        )}
      </span>
      {alreadyFits ? (
        <ArrowDown size={16} className="live-countdown-arrow" aria-hidden="true" />
      ) : (
        <ArrowRight size={16} className="live-countdown-arrow" aria-hidden="true" />
      )}
    </button>
  );
}

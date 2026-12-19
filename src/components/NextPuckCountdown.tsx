import { useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  getNextPuckCountdown,
  projectGameToTimeZone,
  type ClockFormat,
} from '../lib/time';
import type { TournamentGame } from '../data/schedule';

interface NextPuckCountdownProps {
  timeZone: string;
  clockFormat: ClockFormat;
  onJumpToGame: (game: TournamentGame) => void;
}

export function NextPuckCountdown({
  timeZone,
  clockFormat,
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

  return (
    <section
      className="live-countdown-bar"
      data-testid="live-countdown"
      data-phase={countdown.phase}
      data-next-game-id={countdown.nextGame.id}
      aria-label="Next scheduled puck drop countdown"
    >
      <div className="live-countdown-main">
        <span className="live-countdown-dot" aria-hidden="true" />
        <span className="live-countdown-prefix">{countdown.labelPrefix}</span>
        <span
          className="live-countdown-timer tabular"
          data-testid="live-countdown-timer"
          role="timer"
          aria-live="off"
        >
          {countdown.formattedCountdown}
        </span>
      </div>

      <div className="live-countdown-meta">
        <span className="live-countdown-matchup" data-testid="live-countdown-matchup">
          {countdown.matchupLabel}
        </span>
        <span className="live-countdown-when tabular">
          {localGame.localDayShort}, {localGame.localTimeLabel} {localGame.tzAbbr}
        </span>
        <button
          type="button"
          className="live-countdown-jump-btn"
          data-testid="live-countdown-jump-btn"
          aria-label={`Jump to ${countdown.matchupLabel} on ${localGame.localDayShort} at ${localGame.localTimeLabel}`}
          onClick={() => onJumpToGame(countdown.nextGame)}
        >
          <span>View</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

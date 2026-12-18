import { forwardRef, useState } from 'react';
import { motion } from 'motion/react';
import { CalendarPlus, Check, Clock, ExternalLink, MapPin } from 'lucide-react';
import { TOURNAMENT_META } from '../data/schedule';
import { formatArenaReference, type LocalGameView } from '../lib/time';
import { buildGoogleCalendarUrl, downloadGameIcs } from '../lib/ics';
import { NationEmblem } from './NationEmblem';

interface GameCardProps {
  view: LocalGameView;
  index: number;
  visitorTimeZone: string;
  windowEndMin: number;
  onCalendarConfirmed: (message: string) => void;
}

export const GameCard = forwardRef<HTMLElement, GameCardProps>(function GameCard(
  { view, index, visitorTimeZone, windowEndMin, onCalendarConfirmed },
  ref
) {
  const { game } = view;
  const [icsConfirmed, setIcsConfirmed] = useState(false);
  const [gcalConfirmed, setGcalConfirmed] = useState(false);

  const gcalUrl = buildGoogleCalendarUrl(game);

  const handleDownloadIcs = () => {
    downloadGameIcs(game);
    setIcsConfirmed(true);
    onCalendarConfirmed(
      'Calendar file ready (15 min reminder). Open it to add to your calendar.'
    );
    window.setTimeout(() => setIcsConfirmed(false), 2600);
  };

  const handleGoogleCalendar = () => {
    setGcalConfirmed(true);
    onCalendarConfirmed(
      `Opened Google Calendar for ${game.stageLabel}`
    );
    window.setTimeout(() => setGcalConfirmed(false), 2400);
  };

  const hasTbd = game.away.isTbd || game.home.isTbd;
  const showArenaTimeRef = visitorTimeZone !== TOURNAMENT_META.arenaTimeZone;
  const isSingleSlotTbd =
    game.round === 'Quarterfinal' || game.round === 'Semifinal';
  const gameEndMin = view.localMinutesFromMidnight + game.durationMinutes;
  const runsPastWindow = windowEndMin < 1440 && gameEndMin > windowEndMin;

  return (
    <motion.article
      ref={ref}
      layout="position"
      className="game-card"
      data-testid={`game-card-${game.id}`}
      data-medal={Boolean(game.isMedalGame)}
      initial={{ opacity: 0, y: 12, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.99, transition: { duration: 0.1 } }}
      transition={{
        type: 'spring',
        stiffness: 420,
        damping: 32,
        delay: Math.min(index * 0.035, 0.12),
      }}
    >
      <div className="game-time-col">
        <span className="game-puckdrop tabular">{view.localTimeLabel}</span>
        <span className="game-tz-span tabular">
          {view.tzAbbr} (ends ~{view.localEndTimeLabel})
        </span>
        {showArenaTimeRef && (
          <span className="game-arena-ref tabular">
            {formatArenaReference(game)}
          </span>
        )}
      </div>

      <div className="game-main-col">
        <div className="game-stage-row">
          <span
            className="stage-tag"
            data-medal={Boolean(game.isMedalGame)}
            data-tbd={hasTbd && !game.isMedalGame}
          >
            {game.stageLabel}
          </span>
          {view.crossesFromArenaDate && (
            <span className="crossing-tag" data-testid="midnight-crossing-badge">
              <Clock size={12} aria-hidden="true" />
              <span>Next day for you: {view.localDayShort}</span>
            </span>
          )}
          {!view.crossesFromArenaDate && view.crossesMidnightDuringGame && (
            <span className="crossing-tag" data-testid="midnight-crossing-badge">
              <Clock size={12} aria-hidden="true" />
              <span>Finishes past midnight</span>
            </span>
          )}
          {runsPastWindow && (
            <span className="game-overrun-note tabular">
              Runs past window end (~{view.localEndTimeLabel})
            </span>
          )}
          <span className="game-number-note tabular">
            Game {game.gameNumber} of 29
          </span>
        </div>

        <div className="matchup-row">
          {isSingleSlotTbd ? (
            <span className="team-side">
              <NationEmblem team={game.away} />
              <span className="team-name">
                {game.round === 'Quarterfinal'
                  ? 'Teams set after Dec 31 standings'
                  : 'Quarterfinal winners (reseeded Jan 2)'}
              </span>
            </span>
          ) : (
            <>
              <span className="team-side">
                <NationEmblem team={game.away} />
                <span className="team-name">{game.away.name}</span>
              </span>
              <span className="matchup-vs">vs</span>
              <span className="team-side">
                <NationEmblem team={game.home} />
                <span className="team-name">{game.home.name}</span>
              </span>
            </>
          )}
        </div>

        <div className="venue-row">
          <span className="venue-item">
            <MapPin size={14} aria-hidden="true" />
            <span>
              {game.venue.arena}, {game.venue.city}
            </span>
          </span>
          {hasTbd && !isSingleSlotTbd && game.away.bracketNote && (
            <span className="tbd-note">{game.away.bracketNote}</span>
          )}
        </div>
      </div>

      <div className="game-actions-col">
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          className="cal-btn cal-btn-primary"
          data-confirmed={icsConfirmed}
          data-testid={`ics-btn-${game.id}`}
          onClick={handleDownloadIcs}
        >
          {icsConfirmed ? (
            <>
              <Check size={15} aria-hidden="true" />
              <span>File ready</span>
            </>
          ) : (
            <>
              <CalendarPlus size={15} aria-hidden="true" />
              <span>Download .ics</span>
            </>
          )}
        </motion.button>

        <motion.a
          whileTap={{ scale: 0.96 }}
          href={gcalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="cal-btn cal-btn-secondary"
          data-confirmed={gcalConfirmed}
          data-testid={`gcal-btn-${game.id}`}
          onClick={handleGoogleCalendar}
        >
          {gcalConfirmed ? (
            <>
              <Check size={14} aria-hidden="true" />
              <span>Opened</span>
            </>
          ) : (
            <>
              <ExternalLink size={14} aria-hidden="true" />
              <span>Google Calendar</span>
            </>
          )}
        </motion.a>
      </div>
    </motion.article>
  );
});

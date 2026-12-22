import { forwardRef, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CalendarPlus, Check, Clock, Copy, ExternalLink, MapPin } from 'lucide-react';
import { TOURNAMENT_META } from '../data/schedule';
import {
  formatArenaReference,
  type ClockFormat,
  type LocalGameView,
} from '../lib/time';
import {
  buildGoogleCalendarUrl,
  buildOutlookCalendarUrl,
  downloadGameIcs,
  type ReminderMinutes,
} from '../lib/ics';
import { NationEmblem } from './NationEmblem';

interface GameCardProps {
  view: LocalGameView;
  index: number;
  visitorTimeZone: string;
  clockFormat: ClockFormat;
  reminderMinutes: ReminderMinutes;
  isHighlighted?: boolean;
  onCalendarConfirmed: (message: string) => void;
  onCopyGameSnippet: (view: LocalGameView) => Promise<'copied' | 'fallback'>;
}

export const GameCard = forwardRef<HTMLElement, GameCardProps>(function GameCard(
  {
    view,
    index,
    visitorTimeZone,
    clockFormat,
    reminderMinutes,
    isHighlighted,
    onCalendarConfirmed,
    onCopyGameSnippet,
  },
  ref
) {
  const { game } = view;
  const [icsConfirmed, setIcsConfirmed] = useState(false);
  const [gcalConfirmed, setGcalConfirmed] = useState(false);
  const [outlookConfirmed, setOutlookConfirmed] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const icsTimerRef = useRef<number | null>(null);
  const gcalTimerRef = useRef<number | null>(null);
  const outlookTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (icsTimerRef.current !== null) {
        window.clearTimeout(icsTimerRef.current);
      }
      if (gcalTimerRef.current !== null) {
        window.clearTimeout(gcalTimerRef.current);
      }
      if (outlookTimerRef.current !== null) {
        window.clearTimeout(outlookTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const gcalUrl = buildGoogleCalendarUrl(game);
  const outlookUrl = buildOutlookCalendarUrl(game);

  const handleDownloadIcs = () => {
    downloadGameIcs(game, { reminderMinutes });
    setIcsConfirmed(true);
    const reminderNote =
      reminderMinutes === 0 ? 'no reminder' : `${reminderMinutes} min reminder`;
    onCalendarConfirmed(
      `Calendar file ready (${reminderNote}). Open it to add to your calendar.`
    );
    if (icsTimerRef.current !== null) {
      window.clearTimeout(icsTimerRef.current);
    }
    icsTimerRef.current = window.setTimeout(() => {
      icsTimerRef.current = null;
      setIcsConfirmed(false);
    }, 2600);
  };

  const handleGoogleCalendar = () => {
    setGcalConfirmed(true);
    onCalendarConfirmed(`Opened Google Calendar for ${game.stageLabel}`);
    if (gcalTimerRef.current !== null) {
      window.clearTimeout(gcalTimerRef.current);
    }
    gcalTimerRef.current = window.setTimeout(() => {
      gcalTimerRef.current = null;
      setGcalConfirmed(false);
    }, 2400);
  };

  const handleOutlookCalendar = () => {
    setOutlookConfirmed(true);
    onCalendarConfirmed(`Opened Outlook Web for ${game.stageLabel}`);
    if (outlookTimerRef.current !== null) {
      window.clearTimeout(outlookTimerRef.current);
    }
    outlookTimerRef.current = window.setTimeout(() => {
      outlookTimerRef.current = null;
      setOutlookConfirmed(false);
    }, 2400);
  };

  const handleCopySnippet = async () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    const result = await onCopyGameSnippet(view);
    setCopyState(result);
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopyState('idle');
    }, 2400);
  };

  const hasTbd = game.away.isTbd || game.home.isTbd;
  const showArenaTimeRef = visitorTimeZone !== TOURNAMENT_META.arenaTimeZone;
  const isTbdKnockout =
    game.round === 'Quarterfinal' || game.round === 'Semifinal';
  const actionMatchupLabel = isTbdKnockout
    ? game.stageLabel
    : `${game.away.name} vs ${game.home.name}`;
  const tbdSubtitle =
    game.round === 'Quarterfinal'
      ? 'Teams set after Dec 31 standings'
      : game.round === 'Semifinal'
        ? 'Quarterfinal winners (reseeded Jan 2)'
        : game.away.bracketNote ?? 'Teams set after Dec 31 standings';
  const cleanedBracketNote = (() => {
    const rawNote = game.away.bracketNote?.trim();
    if (!rawNote) return '';
    const escapedArena = game.venue.arena.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return rawNote
      .replace(new RegExp(`\\s+at\\s+${escapedArena}\\.?$`, 'i'), '')
      .trim();
  })();

  return (
    <motion.article
      ref={ref}
      layout="position"
      id={`game-${game.id}`}
      tabIndex={-1}
      className="game-card"
      data-testid={`game-card-${game.id}`}
      data-medal={Boolean(game.isMedalGame)}
      data-highlighted={isHighlighted ? 'true' : undefined}
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 6, transition: { duration: 0.09 } }}
      transition={{
        type: 'spring',
        stiffness: 500,
        damping: 38,
        delay: Math.min(index * 0.03, 0.1),
      }}
    >
      <div className="game-time-col">
        <span className="game-puckdrop tabular">{view.localTimeLabel}</span>
        <span className="game-tz-span tabular">
          {view.tzAbbr} (ends ~{view.localEndTimeLabel})
        </span>
        {showArenaTimeRef && (
          <span className="game-arena-ref tabular">
            {formatArenaReference(game, clockFormat)}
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
            {isTbdKnockout ? 'Playoff' : game.stageLabel}
          </span>
          {view.crossesFromArenaDate && (
            <span
              className="crossing-tag"
              data-testid="midnight-crossing-badge"
              data-crossing-kind="start"
            >
              <Clock size={12} aria-hidden="true" />
              <span>Next day for you: {view.localDayShort}</span>
            </span>
          )}
          {!view.crossesFromArenaDate && view.endsAtMidnight && (
            <span
              className="crossing-tag"
              data-testid="midnight-crossing-badge"
              data-crossing-kind="end"
            >
              <Clock size={12} aria-hidden="true" />
              <span>Ends at midnight</span>
            </span>
          )}
          {!view.crossesFromArenaDate && view.crossesMidnightDuringGame && (
            <span
              className="crossing-tag"
              data-testid="midnight-crossing-badge"
              data-crossing-kind="end"
            >
              <Clock size={12} aria-hidden="true" />
              <span>Finishes past midnight</span>
            </span>
          )}
          <span className="game-number-note tabular">
            Game {game.gameNumber} of 29
          </span>
        </div>

        <div className="matchup-row">
          {isTbdKnockout ? (
            <div className="tbd-matchup">
              <NationEmblem team={game.away} />
              <div className="tbd-copy">
                <span className="tbd-headline">{game.stageLabel}</span>
                <span className="tbd-subtitle">{tbdSubtitle}</span>
              </div>
            </div>
          ) : (
            <>
              <span className="team-side">
                <NationEmblem team={game.away} />
                <span className="team-name">{game.away.name}</span>
              </span>
              <span className="matchup-opponent">
                <span className="matchup-vs">vs</span>
                <span className="team-side">
                  <NationEmblem team={game.home} />
                  <span className="team-name">{game.home.name}</span>
                </span>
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
          {hasTbd && !isTbdKnockout && cleanedBracketNote && (
            <span className="tbd-note">{cleanedBracketNote}</span>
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
              <span className="cal-btn-label-full">Add to Calendar (.ics)</span>
              <span className="cal-btn-label-compact">Calendar (.ics)</span>
            </>
          )}
        </motion.button>

        <div className="game-actions-links">
          <motion.a
            whileTap={{ scale: 0.96 }}
            href={gcalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="cal-btn cal-btn-secondary cal-btn-link"
            data-confirmed={gcalConfirmed}
            data-testid={`gcal-btn-${game.id}`}
            aria-label={`Add ${actionMatchupLabel} to Google Calendar`}
            title="Open in Google Calendar"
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
                <span>Google</span>
              </>
            )}
          </motion.a>

          <motion.a
            whileTap={{ scale: 0.96 }}
            href={outlookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="cal-btn cal-btn-secondary cal-btn-link"
            data-confirmed={outlookConfirmed}
            data-testid={`outlook-btn-${game.id}`}
            aria-label={`Add ${actionMatchupLabel} to Outlook Web`}
            title="Open in Outlook Web"
            onClick={handleOutlookCalendar}
          >
            {outlookConfirmed ? (
              <>
                <Check size={14} aria-hidden="true" />
                <span>Opened</span>
              </>
            ) : (
              <>
                <ExternalLink size={14} aria-hidden="true" />
                <span>Outlook</span>
              </>
            )}
          </motion.a>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          className="cal-btn cal-btn-secondary cal-btn-copy"
          data-confirmed={copyState === 'copied'}
          data-copy-state={copyState}
          data-testid={`copy-game-btn-${game.id}`}
          aria-label={`Copy schedule snippet for ${actionMatchupLabel}`}
          onClick={handleCopySnippet}
        >
          {copyState === 'copied' ? (
            <>
              <Check size={14} aria-hidden="true" />
              <span>Snippet copied</span>
            </>
          ) : copyState === 'fallback' ? (
            <>
              <Copy size={14} aria-hidden="true" />
              <span>Copy below</span>
            </>
          ) : (
            <>
              <Copy size={14} aria-hidden="true" />
              <span>Copy details</span>
            </>
          )}
        </motion.button>
      </div>
    </motion.article>
  );
});

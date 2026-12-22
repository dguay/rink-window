import { forwardRef } from 'react';
import { motion } from 'motion/react';
import { CalendarPlus, Check, ChevronDown, Clock, Copy, Download, ExternalLink } from 'lucide-react';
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
import { useBriefState } from '../lib/useBriefState';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';
import { NationEmblem } from './NationEmblem';

interface GameCardProps {
  view: LocalGameView;
  index: number;
  visitorTimeZone: string;
  clockFormat: ClockFormat;
  reminderMinutes: ReminderMinutes;
  isHighlighted?: boolean;
  onFileReady: (message: string) => void;
  onWebCalendarOpened: (message: string) => void;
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
    onFileReady,
    onWebCalendarOpened,
    onCopyGameSnippet,
  },
  ref
) {
  const { game } = view;
  const [calendarLabel, setCalendarLabel] = useBriefState('Add to Calendar', 2600);
  const [copyLabel, setCopyLabel] = useBriefState('Copy', 2400);
  const isCalendarConfirmed = calendarLabel !== 'Add to Calendar';

  const handleDownloadIcs = () => {
    downloadGameIcs(game, { reminderMinutes });
    setCalendarLabel('File ready');
    const reminderNote =
      reminderMinutes === 0 ? 'no reminder' : `${reminderMinutes} min reminder`;
    onFileReady(`Calendar file ready (${reminderNote}). Open it to add to your calendar.`);
  };

  const handleWebCalendar = (service: string) => {
    setCalendarLabel('Opened');
    onWebCalendarOpened(`Opened ${service} for ${game.stageLabel}`);
  };

  const calendarItems: ActionMenuItem[] = [
    {
      id: 'ics',
      label: 'Apple & Outlook (.ics)',
      icon: Download,
      testId: `ics-btn-${game.id}`,
      onSelect: handleDownloadIcs,
    },
    {
      id: 'google',
      label: 'Google Calendar (Web)',
      icon: ExternalLink,
      href: buildGoogleCalendarUrl(game),
      testId: `gcal-btn-${game.id}`,
      onSelect: () => handleWebCalendar('Google Calendar'),
    },
    {
      id: 'outlook',
      label: 'Outlook (Web)',
      icon: ExternalLink,
      href: buildOutlookCalendarUrl(game),
      testId: `outlook-btn-${game.id}`,
      onSelect: () => handleWebCalendar('Outlook Web'),
    },
  ];

  const handleCopySnippet = async () => {
    const result = await onCopyGameSnippet(view);
    setCopyLabel(result === 'copied' ? 'Copied' : 'Copy below');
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

        <div className="game-facts-row">
          <span className="stage-tag" data-medal={Boolean(game.isMedalGame)}>
            {isTbdKnockout ? 'Playoff' : game.stageLabel}
          </span>
          <span>
            {game.venue.arena}, {game.venue.city}
          </span>
          <span className="game-number-note tabular">Game {game.gameNumber} of 29</span>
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
          {hasTbd && !isTbdKnockout && cleanedBracketNote && (
            <span className="tbd-note">{cleanedBracketNote}</span>
          )}
        </div>
      </div>

      <div className="game-actions">
        <ActionMenu
          name={`Add to Calendar: ${actionMatchupLabel}`}
          items={calendarItems}
          className="cal-btn cal-btn-primary"
          testId={`add-btn-${game.id}`}
          confirmed={isCalendarConfirmed}
        >
          {isCalendarConfirmed ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <CalendarPlus size={15} aria-hidden="true" />
          )}
          <span>{calendarLabel}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </ActionMenu>

        <button
          type="button"
          className="copy-game-btn"
          data-confirmed={copyLabel === 'Copied'}
          data-testid={`copy-game-btn-${game.id}`}
          aria-label={`Copy details for ${actionMatchupLabel}`}
          onClick={handleCopySnippet}
        >
          {copyLabel === 'Copied' ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <Copy size={15} aria-hidden="true" />
          )}
          <span>{copyLabel}</span>
        </button>
      </div>
    </motion.article>
  );
});

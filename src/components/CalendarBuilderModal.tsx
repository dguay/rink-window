import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bell,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  X,
} from 'lucide-react';
import { GAMES, type TeamSlot } from '../data/schedule';
import {
  buildCustomIcsFilename,
  CALENDAR_STAGES,
  downloadMultiGameIcs,
  matchesCalendarStage,
  REMINDER_OPTIONS,
  selectCalendarGames,
  type CalendarStageId,
  type ReminderMinutes,
} from '../lib/ics';
import { NationEmblem } from './NationEmblem';
import { CalendarImportHelpList } from './CalendarImportHelp';

export interface NationGroup {
  label: 'Group A' | 'Group B';
  teams: TeamSlot[];
}

interface CalendarBuilderModalProps {
  nationGroups: readonly NationGroup[];
  initialNation?: string;
  reminderMinutes: ReminderMinutes;
  onChangeReminder: (minutes: ReminderMinutes) => void;
  onClose: () => void;
  onCalendarConfirmed: (message: string) => void;
}

const ALL_STAGE_IDS: readonly CalendarStageId[] = CALENDAR_STAGES.map((s) => s.id);

const STAGE_COUNTS: Record<CalendarStageId, number> = {
  'group-a': GAMES.filter((g) => matchesCalendarStage(g, 'group-a')).length,
  'group-b': GAMES.filter((g) => matchesCalendarStage(g, 'group-b')).length,
  relegation: GAMES.filter((g) => matchesCalendarStage(g, 'relegation')).length,
  quarterfinals: GAMES.filter((g) => matchesCalendarStage(g, 'quarterfinals')).length,
  semifinals: GAMES.filter((g) => matchesCalendarStage(g, 'semifinals')).length,
  'bronze-medal': GAMES.filter((g) => matchesCalendarStage(g, 'bronze-medal')).length,
  'gold-medal': GAMES.filter((g) => matchesCalendarStage(g, 'gold-medal')).length,
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'button:not([disabled])',
    'a[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute('hidden') && el.offsetParent !== null
  );
}

export function CalendarBuilderModal({
  nationGroups,
  initialNation = '',
  reminderMinutes,
  onChangeReminder,
  onClose,
  onCalendarConfirmed,
}: CalendarBuilderModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [selectedTeams, setSelectedTeams] = useState<string[]>(() =>
    initialNation ? [initialNation] : []
  );
  const [selectedStages, setSelectedStages] = useState<CalendarStageId[]>([]);
  const [allGames, setAllGames] = useState<boolean>(false);
  const [showImportHelp, setShowImportHelp] = useState<boolean>(false);
  const [downloaded, setDownloaded] = useState<boolean>(false);

  const matchedGames = useMemo(
    () =>
      selectCalendarGames(GAMES, {
        teamCodes: selectedTeams,
        stageIds: selectedStages,
        allGames,
      }),
    [selectedTeams, selectedStages, allGames]
  );

  const isEffectiveAllGames = allGames || matchedGames.length === GAMES.length;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    closeBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const handleToggleAllGames = () => {
    setDownloaded(false);
    if (isEffectiveAllGames) {
      setAllGames(false);
      setSelectedTeams([]);
      setSelectedStages([]);
    } else {
      setAllGames(true);
      setSelectedTeams([]);
      setSelectedStages([]);
    }
  };

  const handleClearSelection = () => {
    setDownloaded(false);
    setAllGames(false);
    setSelectedTeams([]);
    setSelectedStages([]);
  };

  const handleToggleTeam = (code: string) => {
    setDownloaded(false);
    if (allGames) {
      setAllGames(false);
      setSelectedStages([]);
      setSelectedTeams([code]);
      return;
    }
    setSelectedTeams((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  };

  const handleToggleStage = (stageId: CalendarStageId) => {
    setDownloaded(false);
    if (allGames) {
      setAllGames(false);
      setSelectedTeams([]);
      setSelectedStages(ALL_STAGE_IDS.filter((id) => id !== stageId));
      return;
    }
    setSelectedStages((prev) =>
      prev.includes(stageId)
        ? prev.filter((item) => item !== stageId)
        : [...prev, stageId]
    );
  };

  const handleDownloadBundle = () => {
    if (matchedGames.length === 0) return;
    const filename = buildCustomIcsFilename(
      {
        teamCodes: selectedTeams,
        stageIds: selectedStages,
        allGames: isEffectiveAllGames,
      },
      matchedGames.length
    );
    downloadMultiGameIcs(matchedGames, 'custom', filename, { reminderMinutes });
    setDownloaded(true);
    const reminderNote =
      reminderMinutes === 0 ? 'no reminder' : `${reminderMinutes}m reminder`;
    onCalendarConfirmed(
      `Calendar file ready for ${matchedGames.length} ${matchedGames.length === 1 ? 'game' : 'games'} (${reminderNote}). Open it to add to your calendar.`
    );
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }
    confirmTimerRef.current = window.setTimeout(() => {
      confirmTimerRef.current = null;
      setDownloaded(false);
    }, 2400);
  };

  const hasAnySelection =
    isEffectiveAllGames || selectedTeams.length > 0 || selectedStages.length > 0;

  return (
    <motion.div
      className="calendar-builder-backdrop"
      data-testid="calendar-builder-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <motion.div
        ref={dialogRef}
        className="calendar-builder-modal"
        data-testid="calendar-builder-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-builder-title"
        aria-describedby="calendar-builder-desc"
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: 0.16 }}
      >
        <div className="builder-header">
          <div className="builder-heading-copy">
            <h2 id="calendar-builder-title" className="builder-title">
              Custom calendar export
            </h2>
            <p id="calendar-builder-desc" className="builder-subtitle">
              Combine nations, tournament stages, or all 29 games into one spoiler-free .ics bundle.
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="help-close-btn builder-close-btn"
            data-testid="calendar-builder-close"
            aria-label="Close custom calendar builder"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="builder-body">
          <div className="builder-preset-row">
            <button
              type="button"
              className="builder-preset-btn"
              data-testid="builder-preset-all"
              aria-pressed={isEffectiveAllGames}
              onClick={handleToggleAllGames}
            >
              {isEffectiveAllGames && <Check size={14} aria-hidden="true" />}
              <span>All 29 games</span>
            </button>
            <button
              type="button"
              className="builder-clear-btn"
              data-testid="builder-clear-btn"
              disabled={!hasAnySelection}
              onClick={handleClearSelection}
            >
              Clear selection
            </button>
          </div>

          <section className="builder-section" aria-labelledby="builder-nations-heading">
            <div className="builder-section-head">
              <h3 id="builder-nations-heading" className="builder-section-title">
                Participating nations
              </h3>
              <span className="builder-section-hint">
                4 preliminary games each
              </span>
            </div>
            <div className="builder-groups-stack">
              {nationGroups.map((group) => (
                <div key={group.label} className="builder-nation-group">
                  <span className="builder-group-label">{group.label}</span>
                  <div className="builder-team-grid">
                    {group.teams.map((team) => {
                      const isSelected = !allGames && selectedTeams.includes(team.code);
                      return (
                        <button
                          key={team.code}
                          type="button"
                          className="builder-chip builder-team-chip"
                          data-testid={`builder-team-${team.code}`}
                          aria-pressed={isSelected}
                          onClick={() => handleToggleTeam(team.code)}
                        >
                          <NationEmblem team={team} />
                          <span className="builder-chip-label">{team.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="builder-section" aria-labelledby="builder-stages-heading">
            <div className="builder-section-head">
              <h3 id="builder-stages-heading" className="builder-section-title">
                Tournament stages
              </h3>
              <span className="builder-section-hint">
                Overlapping games deduplicate automatically
              </span>
            </div>
            <div className="builder-stage-grid">
              {CALENDAR_STAGES.map((stage) => {
                const isSelected = allGames || selectedStages.includes(stage.id);
                const count = STAGE_COUNTS[stage.id];
                const isMedal =
                  stage.id === 'bronze-medal' || stage.id === 'gold-medal';
                return (
                  <button
                    key={stage.id}
                    type="button"
                    className="builder-chip builder-stage-chip"
                    data-testid={`builder-stage-${stage.id}`}
                    data-medal={isMedal ? 'true' : undefined}
                    aria-pressed={isSelected}
                    onClick={() => handleToggleStage(stage.id)}
                  >
                    <span className="builder-chip-label">{stage.label}</span>
                    <span className="builder-chip-count tabular">{count}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="builder-section" aria-labelledby="builder-reminder-heading">
            <div className="builder-section-head">
              <h3 id="builder-reminder-heading" className="builder-section-title">
                <Bell size={14} aria-hidden="true" />
                <span>Reminder lead time</span>
              </h3>
              <span className="builder-section-hint">
                Saved for every .ics download
              </span>
            </div>
            <div
              className="builder-reminder-group"
              role="group"
              aria-label="Calendar reminder lead time"
            >
              {REMINDER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="builder-reminder-btn tabular"
                  data-testid={`builder-reminder-${opt.value}`}
                  aria-pressed={reminderMinutes === opt.value}
                  onClick={() => {
                    setDownloaded(false);
                    onChangeReminder(opt.value);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="builder-reminder-note">
              {reminderMinutes === 0
                ? 'No reminder alert will be written to downloaded .ics files.'
                : `Each game includes a ${reminderMinutes}-minute pre-puck-drop calendar alert.`}
            </p>
          </section>

          <div className="builder-import-help">
            <button
              type="button"
              className="builder-import-toggle"
              data-testid="builder-import-help-toggle"
              aria-expanded={showImportHelp}
              aria-controls={showImportHelp ? 'builder-import-help-body' : undefined}
              onClick={() => setShowImportHelp((prev) => !prev)}
            >
              <span className="builder-import-toggle-label">
                <HelpCircle size={14} aria-hidden="true" />
                <span>Import help (Apple, Google, Outlook)</span>
              </span>
              {showImportHelp ? (
                <ChevronUp size={15} aria-hidden="true" />
              ) : (
                <ChevronDown size={15} aria-hidden="true" />
              )}
            </button>
            {showImportHelp && (
              <div id="builder-import-help-body" className="builder-import-help-body">
                <CalendarImportHelpList compact />
              </div>
            )}
          </div>
        </div>

        <div className="builder-footer">
          <div className="builder-summary" aria-live="polite">
            <span className="builder-count tabular" data-testid="builder-match-count">
              {matchedGames.length === 0
                ? '0 games selected'
                : `${matchedGames.length} ${matchedGames.length === 1 ? 'game' : 'games'} selected`}
            </span>
            <span className="builder-meta">
              {matchedGames.length === 0
                ? 'Pick at least one nation or stage'
                : reminderMinutes === 0
                  ? 'RFC 5545 .ics, UTC times, no reminder'
                  : `RFC 5545 .ics, UTC times, ${reminderMinutes}m reminder`}
            </span>
          </div>

          <button
            type="button"
            className="cal-btn cal-btn-primary builder-download-btn"
            data-testid="builder-download-btn"
            data-confirmed={downloaded}
            disabled={matchedGames.length === 0}
            onClick={handleDownloadBundle}
          >
            {downloaded ? (
              <>
                <Check size={15} aria-hidden="true" />
                <span>File ready</span>
              </>
            ) : (
              <>
                <CalendarPlus size={15} aria-hidden="true" />
                <span>
                  {matchedGames.length === 0
                    ? 'Download .ics'
                    : `Download ${matchedGames.length} ${matchedGames.length === 1 ? 'game' : 'games'} (.ics)`}
                </span>
              </>
            )}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

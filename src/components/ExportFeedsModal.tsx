import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { motion } from 'motion/react';
import { Bell, CalendarPlus, Check, ChevronDown, Copy, X } from 'lucide-react';
import { GAMES, type TeamSlot } from '../data/schedule';
import { buildFeedHttpsUrl, buildFeedWebcalUrl, getStaticFeedDefinitions } from '../lib/feeds';
import {
  buildCustomIcsFilename,
  CALENDAR_PRESETS,
  CALENDAR_STAGES,
  downloadMultiGameIcs,
  getDefaultCalendarSelection,
  matchesCalendarStage,
  REMINDER_OPTIONS,
  selectCalendarGames,
  type CalendarStageId,
  type ReminderMinutes,
} from '../lib/ics';
import { copyTextToClipboard } from '../lib/share';
import { NationEmblem } from './NationEmblem';

interface NationGroup {
  label: 'Group A' | 'Group B';
  teams: TeamSlot[];
}

type ExportFeedsTab = 'download' | 'feed';

/** Where the dialog opens: one of its tabs, or the reminder choice inside `Custom download`. */
export type ExportFeedsEntry = ExportFeedsTab | 'reminder';

interface GameSelection {
  teamCodes: readonly string[];
  stageIds: readonly CalendarStageId[];
}

const TABS: readonly { id: ExportFeedsTab; label: string }[] = [
  { id: 'download', label: 'Custom download' },
  { id: 'feed', label: 'Live calendar feed' },
];

const STAGE_CHIPS = CALENDAR_STAGES.map((stage) => ({
  ...stage,
  count: GAMES.filter((game) => matchesCalendarStage(game, stage.id)).length,
}));

const FEEDS = getStaticFeedDefinitions();

const HELP_STEPS: Record<ExportFeedsTab, readonly { client: string; steps: string }[]> = {
  download: [
    {
      client: 'Apple Calendar',
      steps:
        'Open the downloaded file on your iPhone, iPad or Mac, then choose which calendar to save the games to.',
    },
    {
      client: 'Google Calendar',
      steps:
        'On a computer, open Google Calendar settings, choose Import & export, and select the file. On a phone, use the Google link on a game card instead.',
    },
    {
      client: 'Outlook',
      steps:
        'Open Outlook on the web, choose Add calendar, then Upload from file, and select the file.',
    },
  ],
  feed: [
    {
      client: 'Apple Calendar',
      steps: 'Choose Subscribe in Calendar, then confirm on your iPhone, iPad or Mac.',
    },
    {
      client: 'Google Calendar',
      steps:
        'Copy the feed link. On a computer, open Google Calendar, select the plus sign beside Other calendars, choose From URL, and paste the link.',
    },
    {
      client: 'Outlook',
      steps:
        'Copy the feed link. In Outlook on the web, choose Add calendar, then Subscribe from web, and paste the link.',
    },
  ],
};

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([tabindex="-1"])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'summary',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null
  );
}

function pluralGames(count: number): string {
  return `${count} ${count === 1 ? 'game' : 'games'}`;
}

/** A flag that switches itself off again, for button confirmations. */
function useBriefFlag(durationMs: number): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(false);
  const timerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  const set = (next: boolean) => {
    window.clearTimeout(timerRef.current);
    setOn(next);
    if (next) timerRef.current = window.setTimeout(() => setOn(false), durationMs);
  };
  return [on, set];
}

function CalendarHelp({ tab }: { tab: ExportFeedsTab }) {
  return (
    <details className="calendar-help" data-testid="calendar-help">
      <summary>
        <span>Help with Apple, Google and Outlook</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <ul>
        {HELP_STEPS[tab].map(({ client, steps }) => (
          <li key={client}>
            <strong>{client}:</strong> {steps}
          </li>
        ))}
      </ul>
    </details>
  );
}

interface DownloadPanelProps {
  nationGroups: readonly NationGroup[];
  selection: GameSelection;
  onChangeSelection: (selection: GameSelection) => void;
  reminderMinutes: ReminderMinutes;
  onChangeReminder: (minutes: ReminderMinutes) => void;
}

function DownloadPanel({
  nationGroups,
  selection,
  onChangeSelection,
  reminderMinutes,
  onChangeReminder,
}: DownloadPanelProps) {
  const { teamCodes, stageIds } = selection;
  const [justDownloaded, setJustDownloaded] = useBriefFlag(2400);
  const [showNextStep, setShowNextStep] = useState<boolean>(false);

  const games = useMemo(() => selectCalendarGames(GAMES, selection), [selection]);
  const isAllGames = games.length === GAMES.length;
  const hasEveryStage = stageIds.length === CALENDAR_STAGES.length;

  const resetConfirmation = () => {
    setJustDownloaded(false);
    setShowNextStep(false);
  };

  const select = (next: GameSelection) => {
    resetConfirmation();
    onChangeSelection(next);
  };

  const isPresetActive = (presetStages: readonly CalendarStageId[]) =>
    presetStages.length === CALENDAR_STAGES.length
      ? isAllGames
      : teamCodes.length === 0 &&
        stageIds.length === presetStages.length &&
        presetStages.every((id) => stageIds.includes(id));

  const toggleTeam = (code: string) => {
    if (teamCodes.includes(code)) {
      select({ teamCodes: teamCodes.filter((item) => item !== code), stageIds });
    } else if (hasEveryStage) {
      // Every game is already in: picking a team narrows the export to that team.
      select({ teamCodes: [code], stageIds: [] });
    } else {
      select({ teamCodes: [...teamCodes, code], stageIds });
    }
  };

  const toggleStage = (id: CalendarStageId) => {
    select({
      teamCodes,
      stageIds: stageIds.includes(id)
        ? stageIds.filter((item) => item !== id)
        : [...stageIds, id],
    });
  };

  const handleDownload = () => {
    downloadMultiGameIcs(
      games,
      'custom',
      buildCustomIcsFilename({ ...selection, allGames: isAllGames }, games.length),
      { reminderMinutes }
    );
    setJustDownloaded(true);
    setShowNextStep(true);
  };

  return (
    <>
      <div className="builder-body">
        <p className="builder-intro">Pick your games and add them to your calendar in one file.</p>

        <div className="builder-preset-row" role="group" aria-label="Quick picks">
          {CALENDAR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="builder-preset-btn"
              data-testid={`builder-preset-${preset.id}`}
              aria-pressed={isPresetActive(preset.stageIds)}
              onClick={() => select({ teamCodes: [], stageIds: preset.stageIds })}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            className="builder-clear-btn"
            data-testid="builder-clear-btn"
            onClick={() => select({ teamCodes: [], stageIds: [] })}
          >
            Clear
          </button>
        </div>

        <section className="builder-section" aria-labelledby="builder-nations-heading">
          <div className="builder-section-head">
            <h3 id="builder-nations-heading" className="builder-section-title">
              Teams
            </h3>
            <span className="builder-section-hint">4 group games each</span>
          </div>
          <div className="builder-groups-stack">
            {nationGroups.map((group) => (
              <div key={group.label} className="builder-nation-group">
                <span className="builder-group-label">{group.label}</span>
                <div className="builder-team-grid">
                  {group.teams.map((team) => (
                    <button
                      key={team.code}
                      type="button"
                      className="builder-chip builder-team-chip"
                      data-testid={`builder-team-${team.code}`}
                      aria-pressed={teamCodes.includes(team.code)}
                      onClick={() => toggleTeam(team.code)}
                    >
                      <NationEmblem team={team} />
                      <span className="builder-chip-label">{team.name}</span>
                    </button>
                  ))}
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
            <span className="builder-section-hint">No game is added twice</span>
          </div>
          <div className="builder-stage-grid">
            {STAGE_CHIPS.map((stage) => (
              <button
                key={stage.id}
                type="button"
                className="builder-chip builder-stage-chip"
                data-testid={`builder-stage-${stage.id}`}
                data-medal={
                  stage.id === 'bronze-medal' || stage.id === 'gold-medal' ? 'true' : undefined
                }
                aria-pressed={stageIds.includes(stage.id)}
                onClick={() => toggleStage(stage.id)}
              >
                <span className="builder-chip-label">{stage.label}</span>
                <span className="builder-chip-count tabular">{stage.count}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="builder-section" aria-labelledby="builder-reminder-heading">
          <div className="builder-section-head">
            <h3 id="builder-reminder-heading" className="builder-section-title">
              Reminder before puck drop
            </h3>
            <span className="builder-section-hint">Saved for every game file you download</span>
          </div>
          <div
            className="builder-reminder-group"
            role="group"
            aria-labelledby="builder-reminder-heading"
          >
            {REMINDER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="builder-reminder-btn tabular"
                data-testid={`builder-reminder-${opt.value}`}
                aria-pressed={reminderMinutes === opt.value}
                onClick={() => {
                  resetConfirmation();
                  onChangeReminder(opt.value);
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <CalendarHelp tab="download" />
      </div>

      <div className="builder-footer">
        <div className="builder-summary" role="status">
          <span className="builder-count tabular" data-testid="builder-match-count">
            {pluralGames(games.length)} selected
          </span>
          <span className="builder-meta">
            {games.length === 0
              ? 'Choose a quick pick, a team or a stage'
              : showNextStep
                ? 'Open the file to add them to your calendar'
                : reminderMinutes === 0
                  ? 'No reminders'
                  : `Reminder ${reminderMinutes} minutes before each game`}
          </span>
        </div>

        <button
          type="button"
          className="cal-btn cal-btn-primary builder-footer-btn"
          data-testid="builder-download-btn"
          data-confirmed={justDownloaded}
          disabled={games.length === 0}
          onClick={handleDownload}
        >
          {justDownloaded ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <CalendarPlus size={15} aria-hidden="true" />
          )}
          <span>
            {justDownloaded
              ? 'File ready'
              : games.length === 0
                ? 'Download'
                : `Download ${pluralGames(games.length)}`}
          </span>
        </button>
      </div>
    </>
  );
}

interface FeedPanelProps {
  nationGroups: readonly NationGroup[];
  feedId: string;
  onChangeFeed: (feedId: string) => void;
}

function FeedPanel({ nationGroups, feedId, onChangeFeed }: FeedPanelProps) {
  const [justCopied, setJustCopied] = useBriefFlag(2400);
  const [status, setStatus] = useState<string>('');
  const [showLink, setShowLink] = useState<boolean>(false);
  const linkInputRef = useRef<HTMLInputElement | null>(null);

  const feed = FEEDS.find((item) => item.id === feedId) ?? FEEDS[0];
  const httpsUrl = buildFeedHttpsUrl(feed.path, window.location.origin);

  const revealLink = (message: string) => {
    flushSync(() => {
      setShowLink(true);
      setStatus(message);
    });
    linkInputRef.current?.focus();
    linkInputRef.current?.select();
  };

  const handleCopy = async () => {
    if ((await copyTextToClipboard(httpsUrl)) === 'copied') {
      setJustCopied(true);
      setStatus('Link copied. Paste it into your calendar app');
      return;
    }
    setJustCopied(false);
    revealLink('Copying was blocked. Copy the selected link yourself');
  };

  return (
    <>
      <div className="builder-body">
        <p className="builder-intro">
          Follow the full tournament or one team right in your calendar. Schedule updates arrive on
          their own, with no scores or spoilers.
        </p>

        <label className="feed-field">
          <span className="builder-section-title">Games to follow</span>
          <span className="feed-select">
            <select
              data-testid="feed-scope-select"
              value={feed.id}
              onChange={(e) => {
                setJustCopied(false);
                setStatus('');
                onChangeFeed(e.target.value);
              }}
            >
              <option value="all">{FEEDS[0].label}</option>
              {nationGroups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.teams.map((team) => {
                    const id = team.code.toLowerCase();
                    return (
                      <option key={id} value={id}>
                        {FEEDS.find((item) => item.id === id)?.label ?? team.name}
                      </option>
                    );
                  })}
                </optgroup>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </span>
        </label>

        <p className="feed-note">
          <Bell size={16} aria-hidden="true" />
          <span>
            Live feeds always come with a 15-minute reminder. To pick another time, use Custom
            download.
          </span>
        </p>

        {showLink ? (
          <label className="feed-field">
            <span className="builder-section-title">Feed link</span>
            <input
              ref={linkInputRef}
              type="text"
              readOnly
              className="feed-link-input"
              data-testid="feed-link-input"
              value={httpsUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
        ) : (
          <button
            type="button"
            className="feed-show-link-btn"
            data-testid="feed-show-link-btn"
            onClick={() => revealLink('Copy the selected link')}
          >
            Show the link to copy it yourself
          </button>
        )}

        <CalendarHelp tab="feed" />
      </div>

      <div className="builder-footer">
        <div className="builder-summary" role="status">
          <span className="builder-count tabular" data-testid="feed-game-count">
            {pluralGames(feed.games.length)}
          </span>
          <span className="builder-meta" data-testid="feed-status">
            {status || 'Shown in your own timezone'}
          </span>
        </div>

        <div className="feed-actions">
          <button
            type="button"
            className="cal-btn cal-btn-secondary builder-footer-btn"
            data-testid="feed-copy-btn"
            data-confirmed={justCopied}
            onClick={handleCopy}
          >
            {justCopied ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Copy size={15} aria-hidden="true" />
            )}
            <span>{justCopied ? 'Link copied' : 'Copy feed link'}</span>
          </button>
          <a
            href={buildFeedWebcalUrl(httpsUrl)}
            className="cal-btn cal-btn-primary builder-footer-btn"
            data-testid="feed-subscribe-link"
            onClick={() => setStatus('Nothing opened? Copy the feed link instead')}
          >
            <CalendarPlus size={15} aria-hidden="true" />
            <span>Subscribe in Calendar</span>
          </a>
        </div>
      </div>
    </>
  );
}

interface ExportFeedsModalProps {
  entry: ExportFeedsEntry;
  nationGroups: readonly NationGroup[];
  highlightedNation: string;
  reminderMinutes: ReminderMinutes;
  onChangeReminder: (minutes: ReminderMinutes) => void;
  onClose: () => void;
  /** Takes focus on close when nothing was focused before opening (the `/calendar` page). */
  fallbackFocusRef: RefObject<HTMLButtonElement | null>;
}

export function ExportFeedsModal({
  entry,
  nationGroups,
  highlightedNation,
  reminderMinutes,
  onChangeReminder,
  onClose,
  fallbackFocusRef,
}: ExportFeedsModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Partial<Record<ExportFeedsTab, HTMLButtonElement | null>>>({});
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const entryRef = useRef(entry);

  const [tab, setTab] = useState<ExportFeedsTab>(entry === 'feed' ? 'feed' : 'download');
  // Both choices live here so they survive switching tabs.
  const [selection, setSelection] = useState<GameSelection>(() =>
    getDefaultCalendarSelection(highlightedNation)
  );
  const [feedId, setFeedId] = useState<string>(highlightedNation.toLowerCase() || 'all');

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const fallback = fallbackFocusRef.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const reminderBtn =
      entryRef.current === 'reminder'
        ? dialogRef.current?.querySelector<HTMLElement>('.builder-reminder-btn[aria-pressed="true"]')
        : null;
    (reminderBtn ?? closeBtnRef.current)?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusables = getFocusableElements(dialogRef.current);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (active === (e.shiftKey ? first : last) || !dialogRef.current.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = prevOverflow;
      const target = opener && opener !== document.body ? opener : fallback;
      target?.focus({ preventScroll: true });
    };
  }, [fallbackFocusRef]);

  const handleTabKeyDown = (e: ReactKeyboardEvent) => {
    const index = TABS.findIndex((item) => item.id === tab);
    let nextIndex: number;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = TABS.length - 1;
    else return;
    e.preventDefault();
    const next = TABS[nextIndex].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <motion.div
      className="export-feeds-backdrop"
      data-testid="export-feeds-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={dialogRef}
        className="export-feeds-modal"
        data-testid="export-feeds-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-feeds-title"
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: 0.16 }}
      >
        <div className="builder-header">
          <h2 id="export-feeds-title" className="builder-title">
            Export &amp; Feeds
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="help-close-btn"
            data-testid="export-feeds-close"
            aria-label="Close Export & Feeds"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="export-tabs" role="tablist" aria-label="Export & Feeds">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`export-tab-${id}`}
              type="button"
              role="tab"
              className="export-tab"
              aria-selected={tab === id}
              aria-controls="export-feeds-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={handleTabKeyDown}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          id="export-feeds-panel"
          className="export-panel"
          role="tabpanel"
          aria-labelledby={`export-tab-${tab}`}
        >
          {tab === 'download' ? (
            <DownloadPanel
              nationGroups={nationGroups}
              selection={selection}
              onChangeSelection={setSelection}
              reminderMinutes={reminderMinutes}
              onChangeReminder={onChangeReminder}
            />
          ) : (
            <FeedPanel nationGroups={nationGroups} feedId={feedId} onChangeFeed={setFeedId} />
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

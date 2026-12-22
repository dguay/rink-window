import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, Copy, Rss } from 'lucide-react';
import {
  buildFeedHttpsUrl,
  buildFeedWebcalUrl,
  getStaticFeedDefinitions,
} from '../lib/feeds';

interface SubscribeFeedsProps {
  selectedNation: string;
  nationGroups: readonly {
    label: string;
    teams: readonly { code: string; name: string }[];
  }[];
  onNotify: (message: string, tone?: 'success' | 'warning') => void;
  /**
   * Scroll this section into view and move focus to its heading once, on mount (the
   * `/calendar` landing page). Focus is not trapped: Tab and scrolling continue normally.
   */
  focusOnMount?: boolean;
}

const FEED_DEFINITIONS = getStaticFeedDefinitions();
const FEED_BY_ID = new Map(FEED_DEFINITIONS.map((feed) => [feed.id, feed]));

export function SubscribeFeeds({
  selectedNation,
  nationGroups,
  onNotify,
  focusOnMount = false,
}: SubscribeFeedsProps) {
  const [feedScope, setFeedScope] = useState<string>(() =>
    selectedNation ? selectedNation.toLowerCase() : 'all'
  );
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const copyTimerRef = useRef<number | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const focusOnMountRef = useRef<boolean>(focusOnMount);

  useEffect(() => {
    if (!focusOnMountRef.current) return;
    // Wait two frames so sibling mount effects (e.g. the day strip centering its active tab)
    // have settled before this section takes the viewport.
    let innerId = 0;
    const outerId = window.requestAnimationFrame(() => {
      innerId = window.requestAnimationFrame(() => {
        focusOnMountRef.current = false;
        sectionRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
        headingRef.current?.focus({ preventScroll: true });
      });
    });
    return () => {
      window.cancelAnimationFrame(outerId);
      window.cancelAnimationFrame(innerId);
    };
  }, []);

  useEffect(() => {
    setFeedScope(selectedNation ? selectedNation.toLowerCase() : 'all');
  }, [selectedNation]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const activeFeed = useMemo(
    () => FEED_BY_ID.get(feedScope) ?? FEED_DEFINITIONS[0],
    [feedScope]
  );

  const httpsUrl = useMemo(
    () =>
      buildFeedHttpsUrl(
        activeFeed.path,
        typeof window !== 'undefined' ? window.location.origin : undefined
      ),
    [activeFeed.path]
  );

  const webcalUrl = useMemo(() => buildFeedWebcalUrl(httpsUrl), [httpsUrl]);

  const scheduleCopyReset = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopyState('idle');
    }, 2200);
  };

  const handleCopyUrl = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(httpsUrl);
      setCopyState('copied');
      scheduleCopyReset();
      onNotify(
        `Feed URL copied for ${activeFeed.label}. Paste it into Google Calendar or Outlook.`,
        'success'
      );
    } catch {
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
      setCopyState('fallback');
      scheduleCopyReset();
      onNotify(
        `Feed URL selected for ${activeFeed.label}. Copy and paste it into your calendar app.`,
        'warning'
      );
    }
  };

  const handleWebcalClick = () => {
    onNotify(
      `Opening calendar subscription for ${activeFeed.label}.`,
      'success'
    );
  };

  return (
    <section
      ref={sectionRef}
      id="calendar-feeds"
      className="subscribe-section"
      data-testid="subscribe-section"
      data-landing-focus={focusOnMount ? 'true' : undefined}
      aria-labelledby="subscribe-heading"
    >
      <div className="subscribe-header">
        <div className="subscribe-heading-group">
          <div className="subscribe-title-row">
            <Rss size={16} className="subscribe-title-icon" aria-hidden="true" />
            <h2
              ref={headingRef}
              id="subscribe-heading"
              className="subscribe-title"
              tabIndex={-1}
            >
              Subscribe to calendar feeds
            </h2>
          </div>
          <p className="subscribe-subtitle">
            Static RFC 5545 feeds with 15m puck drop reminders and stable event IDs. Optional
            playoff matchup updates refresh automatically with zero scores or spoilers.
          </p>
        </div>

        <label className="subscribe-scope-picker">
          <Calendar size={14} className="subscribe-scope-icon" aria-hidden="true" />
          <span className="subscribe-scope-label">Feed</span>
          <select
            className="subscribe-scope-select"
            data-testid="feed-scope-select"
            aria-label="Calendar feed scope"
            value={activeFeed.id}
            onChange={(e) => {
              setFeedScope(e.target.value);
              setCopyState('idle');
            }}
          >
            <option value="all">{FEED_DEFINITIONS[0].label}</option>
            {nationGroups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.teams.map((team) => {
                  const id = team.code.toLowerCase();
                  const def = FEED_BY_ID.get(id);
                  return (
                    <option key={team.code} value={id}>
                      {def ? def.label : team.name}
                    </option>
                  );
                })}
              </optgroup>
            ))}
          </select>
          <ChevronDown size={14} className="subscribe-scope-chevron" aria-hidden="true" />
        </label>
      </div>

      <div className="subscribe-bar">
        <div className="subscribe-url-field">
          <label htmlFor="feed-https-url" className="sr-only">
            HTTPS calendar feed URL
          </label>
          <input
            ref={urlInputRef}
            id="feed-https-url"
            type="text"
            readOnly
            className="subscribe-url-input tabular"
            data-testid="feed-https-input"
            value={httpsUrl}
            aria-label="HTTPS calendar feed URL"
            onFocus={(e) => e.currentTarget.select()}
          />
          <span className="subscribe-game-count tabular" data-testid="feed-game-count">
            {activeFeed.games.length} {activeFeed.games.length === 1 ? 'game' : 'games'}
          </span>
        </div>

        <div className="subscribe-actions">
          <a
            href={webcalUrl}
            className="cal-btn cal-btn-primary subscribe-webcal-btn"
            data-testid="feed-webcal-link"
            onClick={handleWebcalClick}
          >
            <Rss size={15} aria-hidden="true" />
            <span>Subscribe (webcal)</span>
          </a>

          <button
            type="button"
            className="cal-btn cal-btn-secondary subscribe-copy-btn"
            data-testid="feed-copy-btn"
            data-confirmed={copyState === 'copied' ? 'true' : undefined}
            onClick={handleCopyUrl}
          >
            {copyState === 'copied' ? (
              <>
                <Check size={15} aria-hidden="true" />
                <span>URL copied</span>
              </>
            ) : (
              <>
                <Copy size={15} aria-hidden="true" />
                <span>Copy HTTPS URL</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="subscribe-notes-grid" aria-label="Calendar client instructions">
        <div className="subscribe-note-card">
          <h3 className="subscribe-note-title">Apple Calendar</h3>
          <p className="subscribe-note-body">
            Tap Subscribe to open the webcal link on iPhone, iPad, or Mac, or open File, New
            Calendar Subscription with the copied HTTPS URL.
          </p>
        </div>
        <div className="subscribe-note-card">
          <h3 className="subscribe-note-title">Google Calendar</h3>
          <p className="subscribe-note-body">
            Copy the HTTPS URL, open Google Calendar on the web, select Other calendars (+),
            choose From URL, and paste it.
          </p>
        </div>
        <div className="subscribe-note-card">
          <h3 className="subscribe-note-title">Outlook</h3>
          <p className="subscribe-note-body">
            Copy the HTTPS URL, open Add calendar, choose Subscribe from web, paste the link,
            and save the calendar.
          </p>
        </div>
      </div>
    </section>
  );
}

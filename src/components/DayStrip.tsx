import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { TEAMS } from '../data/schedule';
import type { LocalTournamentDay } from '../lib/time';

interface DayStripProps {
  days: readonly LocalTournamentDay[];
  activeDayKey: string;
  onSelectDay: (dateKey: string) => void;
  highlightedNation?: string;
  highlightedNationName?: string;
}

export function getStageMarker(day: LocalTournamentDay): string | null {
  const hasGold = day.games.some((g) => g.game.round === 'Gold Medal');
  const hasBronze = day.games.some((g) => g.game.round === 'Bronze Medal');
  const hasSemi = day.games.some((g) => g.game.round === 'Semifinal');
  const hasQf = day.games.some((g) => g.game.round === 'Quarterfinal');
  const hasOpening = day.games.some((g) => g.game.gameNumber === 1);

  if (hasGold && hasBronze) return 'Medals';
  if (hasGold) return 'Gold';
  if (hasBronze && hasSemi) return 'SF/BRZ';
  if (hasBronze) return 'Bronze';
  if (hasSemi) return 'Semis';
  if (hasQf) return 'QFs';
  if (hasOpening) return 'Open';
  return null;
}

function isMedalGameEntry(game: LocalTournamentDay['games'][number]['game']): boolean {
  return Boolean(
    game.isMedalGame ||
      game.round === 'Gold Medal' ||
      game.round === 'Bronze Medal'
  );
}

export function DayStrip({
  days,
  activeDayKey,
  onSelectDay,
  highlightedNation = '',
  highlightedNationName = '',
}: DayStripProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const mountedRef = useRef(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const highlightedNationLabel = highlightedNation
    ? highlightedNationName || TEAMS[highlightedNation]?.name || highlightedNation
    : '';

  const updateScrollFades = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const nextLeft = el.scrollLeft > 2;
    const nextRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setCanScrollLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanScrollRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  const firstPostPrelimIndex = useMemo(() => {
    let seenPrelim = false;
    for (let i = 0; i < days.length; i += 1) {
      const day = days[i];
      const hasPrelim = day.games.some((g) => g.game.round === 'Preliminary');
      const hasPostPrelim = day.games.some(
        (g) =>
          g.game.round === 'Relegation' ||
          g.game.round === 'Quarterfinal' ||
          g.game.round === 'Semifinal' ||
          g.game.round === 'Bronze Medal' ||
          g.game.round === 'Gold Medal'
      );
      if (hasPrelim) {
        seenPrelim = true;
      }
      if (seenPrelim && (day.isRestDay || (hasPostPrelim && !hasPrelim))) {
        return i;
      }
    }
    return -1;
  }, [days]);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    updateScrollFades();
    const rafId = window.requestAnimationFrame(updateScrollFades);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateScrollFades();
      });
      observer.observe(container);
    }
    window.addEventListener('resize', updateScrollFades);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', updateScrollFades);
    };
  }, [days, updateScrollFades]);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeBtn = container.querySelector<HTMLElement>(
      `[data-day-key="${activeDayKey}"]`
    );
    if (!activeBtn) return;

    activeBtn.scrollIntoView({
      behavior: mountedRef.current ? 'smooth' : 'auto',
      inline: 'center',
      block: 'nearest',
    });
    mountedRef.current = true;
    const rafId = window.requestAnimationFrame(updateScrollFades);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeDayKey, updateScrollFades]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (days.length === 0) return;
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (index + 1) % days.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + days.length) % days.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = days.length - 1;
    }
    if (nextIndex === null) return;

    e.preventDefault();
    const targetDay = days[nextIndex];
    onSelectDay(targetDay.dateKey);
    tabRefs.current.get(targetDay.dateKey)?.focus();
  };

  return (
    <section className="day-strip-section" aria-label="Tournament days">
      <div
        ref={listRef}
        className="day-strip-scroll"
        role="tablist"
        aria-label="Tournament dates"
        data-fade-left={canScrollLeft ? 'true' : 'false'}
        data-fade-right={canScrollRight ? 'true' : 'false'}
        data-highlight-active={highlightedNation ? 'true' : undefined}
        onScroll={updateScrollFades}
      >
        {days.map((day, index) => {
          const isActive = day.dateKey === activeDayKey;
          const stageMarker = getStageMarker(day);
          const medalCount = day.games.filter((g) => isMedalGameEntry(g.game)).length;
          const hasMedalGame = medalCount > 0;
          const isAllTbdDay =
            day.games.length > 0 &&
            day.games.every((g) => g.game.away.isTbd && g.game.home.isTbd);
          const isNationMatch =
            Boolean(highlightedNation) &&
            day.games.some(
              (g) =>
                g.game.away.code === highlightedNation ||
                g.game.home.code === highlightedNation
            );
          const isNationDim = Boolean(
            highlightedNation && !day.isRestDay && !isAllTbdDay && !isNationMatch
          );

          const ariaDetails: string[] = [];
          if (day.isRestDay) {
            ariaDetails.push('Rest day, no games');
          } else {
            const gameCountLabel = `${day.games.length} ${day.games.length === 1 ? 'game' : 'games'}`;
            ariaDetails.push(
              medalCount > 0
                ? `${gameCountLabel} (${medalCount} medal ${medalCount === 1 ? 'game' : 'games'})`
                : gameCountLabel
            );
          }
          if (stageMarker) {
            ariaDetails.push(
              stageMarker === 'SF/BRZ' ? 'Semifinal and Bronze Medal' : stageMarker
            );
          }
          if (isNationMatch && highlightedNationLabel) {
            ariaDetails.push(`includes ${highlightedNationLabel}`);
          }
          const chipAriaLabel = `${day.longLabel}: ${ariaDetails.join(', ')}`;

          return (
            <Fragment key={day.dateKey}>
              {index === firstPostPrelimIndex && (
                <span
                  className="day-strip-divider"
                  aria-hidden="true"
                  title="Playoffs"
                />
              )}
              <button
                ref={(node) => {
                  if (node) {
                    tabRefs.current.set(day.dateKey, node);
                  } else {
                    tabRefs.current.delete(day.dateKey);
                  }
                }}
                id={`day-tab-${day.dateKey}`}
                type="button"
                role="tab"
                tabIndex={isActive ? 0 : -1}
                aria-selected={isActive}
                aria-controls="rink-schedule-panel"
                aria-label={chipAriaLabel}
                data-active={isActive}
                data-rest={day.isRestDay}
                data-medal={hasMedalGame ? 'true' : undefined}
                data-nation-match={isNationMatch ? 'true' : undefined}
                data-nation-dim={isNationDim ? 'true' : undefined}
                data-day-key={day.dateKey}
                className="day-chip"
                onClick={() => onSelectDay(day.dateKey)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
              >
                {isActive && (
                  <motion.span
                    layoutId="active-day-pill"
                    className="day-chip-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="day-chip-weekday">{day.weekdayShort}</span>
                <span className="day-chip-date tabular">
                  {day.monthShort} {day.dayNumber}
                </span>
                <span className="day-chip-dots" aria-hidden="true">
                  {day.isRestDay ? (
                    <span className="day-rest-label">Rest</span>
                  ) : (
                    day.games.map((gv) => {
                      const dotNationMatch =
                        Boolean(highlightedNation) &&
                        (gv.game.away.code === highlightedNation ||
                          gv.game.home.code === highlightedNation);
                      return (
                        <span
                          key={gv.game.id}
                          className="day-dot"
                          data-medal={isMedalGameEntry(gv.game)}
                          data-nation-match={dotNationMatch ? 'true' : undefined}
                        />
                      );
                    })
                  )}
                </span>
                {stageMarker && <span className="day-tag">{stageMarker}</span>}
              </button>
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}

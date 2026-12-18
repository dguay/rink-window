import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import type { LocalTournamentDay } from '../lib/time';

interface DayStripProps {
  days: readonly LocalTournamentDay[];
  activeDayKey: string;
  onSelectDay: (dateKey: string) => void;
}

function getStageMarker(day: LocalTournamentDay): string | null {
  if (day.games.some((g) => g.game.round === 'Gold Medal')) return 'Medals';
  if (day.games.some((g) => g.game.round === 'Semifinal')) return 'Semis';
  if (day.games.some((g) => g.game.round === 'Quarterfinal')) return 'QFs';
  if (day.dateKey === '2026-12-26') return 'Open';
  return null;
}

export function DayStrip({ days, activeDayKey, onSelectDay }: DayStripProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);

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
  }, [activeDayKey]);

  return (
    <section className="day-strip-section" aria-label="Tournament days">
      <div
        ref={listRef}
        className="day-strip-scroll"
        role="tablist"
        aria-label="Select tournament day"
      >
        {days.map((day) => {
          const isActive = day.dateKey === activeDayKey;
          const stageMarker = getStageMarker(day);
          return (
            <button
              key={day.dateKey}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-active={isActive}
              data-rest={day.isRestDay}
              data-day-key={day.dateKey}
              className="day-chip"
              onClick={() => onSelectDay(day.dateKey)}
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
                  day.games.map((gv) => (
                    <span
                      key={gv.game.id}
                      className="day-dot"
                      data-medal={Boolean(gv.game.isMedalGame)}
                    />
                  ))
                )}
              </span>
              {stageMarker && <span className="day-tag">{stageMarker}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

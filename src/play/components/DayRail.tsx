import { useEffect, useRef } from 'react';
import { PLAY_DAYS } from '../lib/days';
import type { PlayRecord } from '../lib/record';

interface DayRailProps {
  activeDateKey: string;
  record: PlayRecord;
  onSelect: (dateKey: string) => void;
}

/** The 11 tournament days; a check marks the days finished in this browser. */
export function DayRail({ activeDateKey, record, onSelect }: DayRailProps) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    const chip = list?.querySelector<HTMLElement>('[aria-current]');
    if (list && chip) list.scrollLeft = chip.offsetLeft - (list.clientWidth - chip.offsetWidth) / 2;
  }, [activeDateKey]);

  return (
    <nav aria-label="Tournament days">
      <ol ref={listRef} className="play-days">
        {PLAY_DAYS.map((day) => {
          const done = Boolean(record.days[day.dateKey]);
          const count = `${day.games.length} ${day.games.length === 1 ? 'game' : 'games'}`;
          return (
            <li key={day.dateKey}>
              <button
                type="button"
                className="play-day"
                data-testid={`play-day-${day.dateKey}`}
                data-rest={day.isRest}
                data-done={done}
                aria-current={day.dateKey === activeDateKey ? 'date' : undefined}
                onClick={() => onSelect(day.dateKey)}
              >
                <span className="play-day-date">{day.shortLabel}</span>
                <span className="play-day-note">
                  {done ? 'Played' : day.isRest ? 'Rest' : count}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

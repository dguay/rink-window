import { useEffect, useMemo, useState } from 'react';
import { getTimelineNowMarker, type ClockFormat } from '../lib/time';

interface TimelineNowMarkerProps {
  timeZone: string;
  activeDayKey: string;
  clockFormat: ClockFormat;
}

export function TimelineNowMarker({
  timeZone,
  activeDayKey,
  clockFormat,
}: TimelineNowMarkerProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      const current = Date.now();
      setNowMs((prev) => {
        const prevMarker = getTimelineNowMarker(prev, timeZone, activeDayKey, clockFormat);
        const nextMarker = getTimelineNowMarker(current, timeZone, activeDayKey, clockFormat);
        if (!prevMarker && !nextMarker) return prev;
        if (
          prevMarker &&
          nextMarker &&
          prevMarker.dateKey === nextMarker.dateKey &&
          prevMarker.minutesFromMidnight === nextMarker.minutesFromMidnight &&
          prevMarker.timeLabel === nextMarker.timeLabel
        ) {
          return prev;
        }
        return current;
      });
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [activeDayKey, clockFormat, timeZone]);

  const marker = useMemo(
    () => getTimelineNowMarker(nowMs, timeZone, activeDayKey, clockFormat),
    [activeDayKey, clockFormat, nowMs, timeZone]
  );

  if (!marker) {
    return null;
  }

  const edgeAlign =
    marker.percentOfDay < 8
      ? 'left'
      : marker.percentOfDay > 92
        ? 'right'
        : undefined;

  return (
    <div
      className="rink-now-marker"
      data-testid="timeline-now-marker"
      data-minutes={marker.minutesFromMidnight}
      data-time-label={marker.timeLabel}
      style={{ left: `${marker.percentOfDay}%` }}
      role="img"
      aria-label={`Current local time: ${marker.timeLabel} (${marker.tzAbbr})`}
    >
      <span className="rink-now-badge" data-edge={edgeAlign} aria-hidden="true">
        <span className="rink-now-dot" />
        <span>NOW</span>
      </span>
      <span className="rink-now-line" aria-hidden="true" />
    </div>
  );
}

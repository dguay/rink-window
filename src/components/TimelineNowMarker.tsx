import { useEffect, useMemo, useState } from 'react';
import { getTimelineNowMarker, type ClockFormat } from '../lib/time';
import type { TimelineScale } from '../lib/timelineScale';

interface TimelineNowMarkerProps {
  timeZone: string;
  activeDayKey: string;
  clockFormat: ClockFormat;
  scale: TimelineScale;
  /** Where the window's start grip sits on the top rail, or null when it is hidden. */
  startGripPercent: number | null;
}

export function TimelineNowMarker({
  timeZone,
  activeDayKey,
  clockFormat,
  scale,
  startGripPercent,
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

  const percent = scale.toPercent(marker.minutesFromMidnight);
  const edgeAlign = percent < 8 ? 'left' : percent > 92 ? 'right' : undefined;
  // The badge normally rides the top rail; it drops to the bottom one when the start grip is there.
  const gripInTheWay = startGripPercent !== null && Math.abs(percent - startGripPercent) < 18;

  return (
    <div
      className="rink-now-marker"
      data-testid="timeline-now-marker"
      data-minutes={marker.minutesFromMidnight}
      data-time-label={marker.timeLabel}
      style={{ left: `${percent}%` }}
      role="img"
      aria-label={`Current local time: ${marker.timeLabel} (${marker.tzAbbr})`}
    >
      <span className="rink-now-badge" data-edge={edgeAlign} data-rail={gripInTheWay ? 'bottom' : undefined} aria-hidden="true">
        <span className="rink-now-dot" />
        <span>Now</span>
      </span>
      <span className="rink-now-line" aria-hidden="true" />
    </div>
  );
}

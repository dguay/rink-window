import { useEffect, useRef, useState } from 'react';

/** State that falls back to `idle` by itself, for button confirmations. */
export function useBriefState<T>(idle: T, durationMs: number): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(idle);
  const timerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  const set = (next: T) => {
    window.clearTimeout(timerRef.current);
    setValue(next);
    if (next !== idle) timerRef.current = window.setTimeout(() => setValue(idle), durationMs);
  };
  return [value, set];
}

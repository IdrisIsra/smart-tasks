import { useEffect, useState } from 'react';

/** Current time in ms, re-rendering every second while `on` (for live timers). */
export function useSecondTicker(on: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

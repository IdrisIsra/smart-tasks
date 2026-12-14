import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { toDateKey } from '../model/task';

/** Today's local date key (YYYY-MM-DD). Updates past midnight and when the app comes back to the foreground. */
export function useDateKey(): string {
  const [key, setKey] = useState(() => toDateKey(new Date()));
  useEffect(() => {
    const check = () => setKey((k) => {
      const now = toDateKey(new Date());
      return now === k ? k : now;
    });
    const id = setInterval(check, 30000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
  return key;
}

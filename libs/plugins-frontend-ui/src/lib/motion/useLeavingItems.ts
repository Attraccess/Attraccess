import { useEffect, useRef, useState } from 'react';
import { useMotionLevel } from './useMotionLevel';

export const LEAVE_MS = 420;

/**
 * The items to render: the current ones, plus those that just disappeared for `LEAVE_MS` (flagged `leaving`), so a row
 * can collapse before it unmounts. At Off rows go at once.
 */
export function useLeavingItems<T>(items: readonly T[], keyOf: (item: T) => string | number) {
  const { level } = useMotionLevel();
  const [leaving, setLeaving] = useState<readonly T[]>([]);
  const previous = useRef<readonly T[]>(items);
  const keyRef = useRef(keyOf);

  useEffect(() => {
    keyRef.current = keyOf;
  });

  useEffect(() => {
    const before = previous.current;
    previous.current = items;
    if (level === 'off') {
      setLeaving((current) => (current.length ? [] : current));
      return;
    }
    const keys = new Set(items.map((item) => keyRef.current(item)));
    const gone = before.filter((item) => !keys.has(keyRef.current(item)));
    if (!gone.length) return;
    setLeaving((current) => [...current.filter((item) => !keys.has(keyRef.current(item))), ...gone]);
    const timer = setTimeout(() => {
      const goneKeys = new Set(gone.map((item) => keyRef.current(item)));
      setLeaving((current) => current.filter((item) => !goneKeys.has(keyRef.current(item))));
    }, LEAVE_MS);
    return () => clearTimeout(timer);
  }, [items, level]);

  return [
    ...items.map((item) => ({ item, leaving: false })),
    ...leaving
      .filter((item) => !items.some((it) => keyRef.current(it) === keyRef.current(item)))
      .map((item) => ({ item, leaving: true })),
  ];
}

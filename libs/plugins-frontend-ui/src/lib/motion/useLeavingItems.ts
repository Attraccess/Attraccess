import { useEffect, useRef, useState } from 'react';
import { useMotionLevel } from './useMotionLevel';

/** How long a row stays mounted while it collapses, and how long a new row counts as growing in. */
export const LEAVE_MS = 420;

type Key = string | number;

export interface LeavingItem<T> {
  key: Key;
  item: T;
  /** Gone from the list; collapsing until it unmounts. */
  leaving: boolean;
  /** Added after the list first showed rows, and still growing in. Never set on first load or at Off. */
  entering: boolean;
}

interface Snapshot<T> {
  /** The current keys, so a new array with the same keys changes nothing. */
  signature: string;
  animate: boolean;
  /** Rendered order, leaving rows included where they were. */
  order: Key[];
  /** The items present at the last change, so a removed one can still render while it leaves. */
  present: Map<Key, T>;
  leaving: Map<Key, T>;
  entering: ReadonlySet<Key>;
  /** The list has loaded (empty or not), so rows added from now on grow in. */
  primed: boolean;
}

const NO_ITEMS: readonly unknown[] = [];

const signatureOf = (keys: readonly Key[], loaded: boolean) => (loaded ? JSON.stringify(keys) : 'loading');

/** Places the current keys in order, each leaving key just before the key that followed it last time. */
function mergeOrder(previous: readonly Key[], current: readonly Key[], leaving: ReadonlyMap<Key, unknown>): Key[] {
  const present = new Set(current);
  const before = new Map<Key, Key[]>();
  let pending: Key[] = [];
  for (const key of previous) {
    if (present.has(key)) {
      before.set(key, pending);
      pending = [];
    } else if (leaving.has(key)) {
      pending.push(key);
    }
  }
  const order: Key[] = [];
  for (const key of current) order.push(...(before.get(key) ?? []), key);
  // New leaving keys not in the previous order cannot occur; trailing ones stay at the end.
  return [...order, ...pending];
}

function advance<T>(
  previous: Snapshot<T>,
  keys: Key[],
  items: readonly T[],
  animate: boolean,
  loaded: boolean,
): Snapshot<T> {
  const present = new Map(keys.map((key, index) => [key, items[index]] as const));
  const leaving = new Map<Key, T>();
  if (animate) {
    for (const key of previous.order) {
      if (present.has(key)) continue;
      if (previous.leaving.has(key)) leaving.set(key, previous.leaving.get(key) as T);
      else if (previous.present.has(key)) leaving.set(key, previous.present.get(key) as T);
    }
  }
  const entering = new Set<Key>();
  if (animate) {
    for (const key of keys) {
      const isNew = !previous.present.has(key) && !previous.leaving.has(key);
      if (previous.entering.has(key) || (previous.primed && isNew)) entering.add(key);
    }
  }
  return {
    signature: signatureOf(keys, loaded),
    animate,
    order: mergeOrder(previous.order, keys, leaving),
    present,
    leaving,
    entering,
    primed: previous.primed || loaded,
  };
}

function withoutKey<T>(snapshot: Snapshot<T>, key: Key, from: 'leaving' | 'entering'): Snapshot<T> {
  if (from === 'entering') {
    if (!snapshot.entering.has(key)) return snapshot;
    const entering = new Set(snapshot.entering);
    entering.delete(key);
    return { ...snapshot, entering };
  }
  if (!snapshot.leaving.has(key)) return snapshot;
  const leaving = new Map(snapshot.leaving);
  leaving.delete(key);
  return { ...snapshot, leaving, order: snapshot.order.filter((candidate) => candidate !== key) };
}

/** Starts a timer for each key of `keys` without one, and stops those whose key is no longer listed. */
function syncTimers(timers: Map<Key, ReturnType<typeof setTimeout>>, keys: Iterable<Key>, onDone: (key: Key) => void) {
  const wanted = new Set(keys);
  for (const [key, timer] of timers) {
    if (wanted.has(key)) continue;
    clearTimeout(timer);
    timers.delete(key);
  }
  for (const key of wanted) {
    if (timers.has(key)) continue;
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        onDone(key);
      }, LEAVE_MS),
    );
  }
}

/**
 * The rows to render: the current items, plus those that just disappeared for `LEAVE_MS` (flagged `leaving`, at the
 * place they had), so a row can collapse before it unmounts. `undefined` means the list is still loading: rows added
 * after it loaded (also to an empty list) are flagged `entering` while they grow in, the first rows are not. Keyed on `keyOf`, so a new array with the same keys changes nothing. At Off rows come
 * and go at once.
 */
export function useLeavingItems<T>(loadedItems: readonly T[] | undefined, keyOf: (item: T) => Key): LeavingItem<T>[] {
  const { level } = useMotionLevel();
  const animate = level !== 'off';
  const loaded = loadedItems !== undefined;
  const items = loadedItems ?? (NO_ITEMS as readonly T[]);
  const keys = items.map(keyOf);
  const signature = signatureOf(keys, loaded);
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(() =>
    advance(
      { signature: '', animate, order: [], present: new Map(), leaving: new Map(), entering: new Set(), primed: false },
      keys,
      items,
      animate,
      loaded,
    ),
  );

  // Adjusting state while rendering (instead of in an effect) keeps a removed row mounted without a frame in between,
  // so its collapse can run.
  let current = snapshot;
  if (snapshot.signature !== signature || snapshot.animate !== animate) {
    current = advance(snapshot, keys, items, animate, loaded);
    setSnapshot(current);
  }

  const leaveTimers = useRef(new Map<Key, ReturnType<typeof setTimeout>>());
  const enterTimers = useRef(new Map<Key, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    syncTimers(leaveTimers.current, snapshot.leaving.keys(), (key) =>
      setSnapshot((latest) => withoutKey(latest, key, 'leaving')),
    );
    syncTimers(enterTimers.current, snapshot.entering, (key) =>
      setSnapshot((latest) => withoutKey(latest, key, 'entering')),
    );
  }, [snapshot.leaving, snapshot.entering]);
  useEffect(() => {
    const leave = leaveTimers.current;
    const enter = enterTimers.current;
    return () => {
      for (const timers of [leave, enter]) {
        timers.forEach((timer) => clearTimeout(timer));
        timers.clear();
      }
    };
  }, []);

  const byKey = new Map(keys.map((key, index) => [key, items[index]] as const));
  return current.order.flatMap((key): LeavingItem<T>[] => {
    if (byKey.has(key)) {
      return [{ key, item: byKey.get(key) as T, leaving: false, entering: current.entering.has(key) }];
    }
    const item = current.leaving.get(key);
    return current.leaving.has(key) ? [{ key, item: item as T, leaving: true, entering: false }] : [];
  });
}

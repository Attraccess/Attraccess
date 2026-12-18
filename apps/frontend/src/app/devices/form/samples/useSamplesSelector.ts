import { useRef, useSyncExternalStore } from 'react';
import { useLiveSamples } from './LiveSamplesContext';
import { NO_SAMPLES, type ServerSamples } from './serverSamples';

const noSubscription = () => () => undefined;

interface Selected<T> {
  samples: ServerSamples;
  key: string;
  result: T;
}

/**
 * Something about what a server sent, for SuggestingTextInput, RecentPayloads and ListeningLine. Batches come every
 * 250 ms: the component renders again only when what it selects changes, not for every batch.
 *
 * @param key names what `select` depends on besides the samples; a new key selects again.
 */
export function useSamplesSelector<T>(
  serverId: number | null,
  select: (samples: ServerSamples) => T,
  key: string,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const live = useLiveSamples();
  const last = useRef<Selected<T> | null>(null);
  const snapshot = () => {
    const samples = live?.store.of(serverId) ?? NO_SAMPLES;
    const before = last.current;
    if (before && before.samples === samples && before.key === key) return before.result;
    const selected = select(samples);
    const result = before && before.key === key && isEqual(before.result, selected) ? before.result : selected;
    last.current = { samples, key, result };
    return result;
  };
  return useSyncExternalStore(live?.store.subscribe ?? noSubscription, snapshot, snapshot);
}

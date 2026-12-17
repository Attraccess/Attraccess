import { useMemo } from 'react';
import { recentPayloads } from './suggestions';
import { useServerSamples } from './useServerSamples';

/** The last messages on a topic, to fill in what an action sends. */
export function useRecentPayloads(connectionId: string | null, topic: string): readonly string[] {
  const samples = useServerSamples({ connectionId });
  return useMemo(() => recentPayloads(samples, topic), [samples, topic]);
}

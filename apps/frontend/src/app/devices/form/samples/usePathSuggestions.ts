import { useMemo } from 'react';
import { pathSuggestions, type Suggestion } from './suggestions';
import { useServerSamples } from './useServerSamples';

/** The paths into the JSON messages on a topic, for the fields that say where a value is. */
export function usePathSuggestions(connectionId: string | null, topic: string): readonly Suggestion[] {
  const samples = useServerSamples({ connectionId });
  return useMemo(() => pathSuggestions(samples, topic), [samples, topic]);
}

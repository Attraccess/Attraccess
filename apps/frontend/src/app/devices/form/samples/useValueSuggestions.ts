import { useMemo } from 'react';
import { valueSuggestions, type Suggestion } from './suggestions';
import { useServerSamples } from './useServerSamples';

/** The values seen at a path of the messages on a topic, for the fields that name a value of the device. */
export function useValueSuggestions(connectionId: string | null, topic: string, path: string): readonly Suggestion[] {
  const samples = useServerSamples({ connectionId });
  return useMemo(() => valueSuggestions(samples, topic, path), [samples, topic, path]);
}

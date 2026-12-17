import { useMemo } from 'react';
import { topicSuggestions, type Suggestion } from './suggestions';
import { useServerSamples } from './useServerSamples';

/** The topics seen on the server of a connection, for its topic fields. */
export function useTopicSuggestions(connectionId: string | null): readonly Suggestion[] {
  const samples = useServerSamples({ connectionId });
  return useMemo(() => topicSuggestions(samples), [samples]);
}

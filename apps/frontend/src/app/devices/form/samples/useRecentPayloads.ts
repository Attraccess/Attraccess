import { useLiveSamples } from './LiveSamplesContext';
import { recentPayloads } from './suggestions';
import { useSamplesSelector } from './useSamplesSelector';

const sameTexts = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((text, index) => text === b[index]);

/** The last messages on a topic of the device's server, for RecentPayloads under the message of an action. */
export function useRecentPayloads(topic: string): readonly string[] {
  const serverId = useLiveSamples()?.serverId ?? null;
  return useSamplesSelector(serverId, (samples) => recentPayloads(samples, topic), `${serverId}:${topic}`, sameTexts);
}

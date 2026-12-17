import { recentPayloads } from './suggestions';
import { useConnectionServer } from './useConnectionServer';
import { useSamplesSelector } from './useSamplesSelector';

const sameTexts = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((text, index) => text === b[index]);

/** The last messages on a topic, for RecentPayloads under the message of an action. */
export function useRecentPayloads(connectionId: string | null, topic: string): readonly string[] {
  const serverId = useConnectionServer(connectionId);
  return useSamplesSelector(serverId, (samples) => recentPayloads(samples, topic), `${serverId}:${topic}`, sameTexts);
}

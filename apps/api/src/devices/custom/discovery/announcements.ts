import { setTimeout as wait } from 'node:timers/promises';
import type { MqttTopicsService, TopicMessage } from '../mqtt/mqtt-topics.service';
import { announcedEntities, announcementFilters, type AnnouncedEntity } from './announcement';

/** The entities the broker keeps announced under a prefix, and whatever else is announced within `listenMs`. */
export async function heardEntities(
  topics: MqttTopicsService,
  serverId: number,
  prefix: string,
  listenMs: number,
): Promise<AnnouncedEntity[]> {
  // The last announcement on every topic.
  const last = new Map<string, TopicMessage>();
  const hear = (message: TopicMessage) => void last.set(message.topic, message);
  const releases = announcementFilters(prefix).map((filter) => {
    const release = topics.listen(serverId, filter, null, hear);
    // Another search may be on its way already.
    for (const message of topics.kept(serverId, filter)) hear(message);
    return release;
  });
  try {
    await wait(listenMs);
  } finally {
    for (const release of releases) release();
  }
  return [...last.values()].flatMap(({ topic, text }) => announcedEntities(prefix, topic, text) ?? []);
}

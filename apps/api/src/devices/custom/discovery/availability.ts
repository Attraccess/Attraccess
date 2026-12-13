// How an announced device says whether it is online, as far as one topic can tell it.
import type { CustomDeviceDefinitionInput } from '@attraccess/application-models';
import { isPublishTopic } from '../../../mqtt/topic-filter';
import type { Config } from './abbreviations';
import { CONNECTION } from './entities';
import { haText, placeOfTemplate } from './templates';

export type Availability = NonNullable<CustomDeviceDefinitionInput['availability']>;

/** `none`: it does not say. `partly`: it depends on more than the one topic. `unsupported`: no topic tells it alone. */
export type AvailabilityResult = {
  availability: Availability | null;
  support: 'none' | 'full' | 'partly' | 'unsupported';
};

function one(item: Config, defaults: Config): Availability | null {
  const path = placeOfTemplate(item.value_template);
  if (typeof item.topic !== 'string' || !isPublishTopic(item.topic) || path === null) return null;
  return {
    connectionId: CONNECTION,
    topic: item.topic,
    path: path === '' ? null : path,
    online: haText(item.payload_available ?? defaults.payload_available ?? 'online'),
    offline: haText(item.payload_not_available ?? defaults.payload_not_available ?? 'offline'),
  };
}

function ofEntity(config: Config): AvailabilityResult {
  const listed = Array.isArray(config.availability) ? (config.availability as Config[]) : [];
  const items = config.availability_topic
    ? [{ topic: config.availability_topic, value_template: config.availability_template }]
    : listed;
  if (items.length === 0) return { availability: null, support: 'none' };
  const usable = items.map((item) => one(item, config));
  // With `all` each topic can say "offline" alone; the device's own one usually comes after that of its bridge.
  const alone = items.length === 1 || config.availability_mode === 'all';
  const availability = alone ? ([...usable].reverse().find((item) => item !== null) ?? null) : null;
  if (!availability) return { availability: null, support: 'unsupported' };
  return { availability, support: items.length === 1 ? 'full' : 'partly' };
}

/** One answer for the whole device: what most of its entities say. */
export function availabilityOf(configs: readonly Config[]): AvailabilityResult {
  const counted = new Map<string, { result: AvailabilityResult; times: number }>();
  for (const config of configs) {
    const result = ofEntity(config);
    const key = JSON.stringify(result.availability);
    const known = counted.get(key);
    if (known) known.times += 1;
    else counted.set(key, { result, times: 1 });
  }
  const [first, ...others] = [...counted.values()].sort((a, b) => b.times - a.times);
  if (!first) return { availability: null, support: 'none' };
  const { availability, support } = first.result;
  return { availability, support: others.length > 0 && support === 'full' ? 'partly' : support };
}

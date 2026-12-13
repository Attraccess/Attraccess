import type { CustomDeviceEventDefinition } from '@attraccess/application-models';
import { MAIN_DEVICE_PART, type DeviceEventOccurrence } from '@attraccess/plugins-backend-sdk';
import { textOf, valueAt } from '../model/value-path';
import type { TopicMessage } from './mqtt-topics.service';

/** The event a message is; null when it does not count as one. */
export function eventOf(
  { key, includeRetained, match }: CustomDeviceEventDefinition,
  { id, topic, payload, content, retained, observedAt }: TopicMessage,
): DeviceEventOccurrence | null {
  if (retained && !includeRetained) return null;
  if (match) {
    const found = valueAt(content, match.path);
    if (!('value' in found) || textOf(found.value) !== match.value) return null;
  }
  return {
    part: MAIN_DEVICE_PART,
    event: key,
    // Only a kept message can reach a flow twice.
    ...(retained ? { id } : {}),
    data: { topic, payload },
    observedAt,
  };
}

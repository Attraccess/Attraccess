import { CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS } from '@attraccess/application-models';
import { commonDefinitionOf, orNull, type Json } from './definitionItems';
import { rewrittenMqttRequest } from './mqttItems';
import type { DraftAvailability, DraftEvent, DraftMqttRequest, DraftMqttSource, MqttDeviceDraft } from './mqttDraft';

const sourceOf = ({ topic, qos, staleAfterMinutes }: DraftMqttSource): Json => ({
  topic: topic.trim(),
  qos,
  staleAfterMinutes,
});

const requestOf = ({ topic, payload, qos, retain, reply }: DraftMqttRequest): Json => ({
  topic: topic.trim(),
  payload,
  qos,
  retain,
  reply: reply && {
    topic: reply.topic.trim(),
    timeoutSeconds: reply.timeoutSeconds ?? CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS,
  },
});

const availabilityOf = ({ topic, path, online, offline }: DraftAvailability): Json => ({
  topic: topic.trim(),
  path: orNull(path),
  online,
  offline,
});

const eventOf = ({ key, name, topic, qos, includeRetained, match }: DraftEvent): Json => ({
  key,
  name: name.trim(),
  topic: topic.trim(),
  qos,
  includeRetained,
  match: match && { path: orNull(match.path), value: match.value },
});

/** The `MqttDeviceDefinition` sent to the API: the server it is on, its availability, states, events and actions. */
export const mqttDefinitionOf = (draft: MqttDeviceDraft): Json => ({
  ...commonDefinitionOf(draft, sourceOf, requestOf, rewrittenMqttRequest),
  discoveryId: draft.discoveryId,
  ...(draft.picture && { picture: draft.picture }),
  serverId: draft.serverId,
  availability: draft.availability && availabilityOf(draft.availability),
  events: draft.events.map(eventOf),
});

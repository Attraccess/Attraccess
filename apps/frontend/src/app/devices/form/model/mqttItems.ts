import type { DraftEvent, DraftMqttRequest, DraftMqttSource, MqttDeviceDraft } from './mqttDraft';
import { markedEmpty, NEW_GENERAL, newKeyed } from './newItems';

export const newMqttSource = (): DraftMqttSource => ({ topic: '', qos: null, staleAfterMinutes: null });

export const newMqttRequest = (): DraftMqttRequest => ({
  topic: '',
  payload: '',
  qos: null,
  retain: null,
  reply: null,
});

export const newEvent = (events: readonly DraftEvent[]): DraftEvent => ({
  ...newKeyed(events, 'event'),
  topic: '',
  qos: null,
  includeRetained: false,
  match: null,
});

/** An MQTT device that nothing was entered for, on the server when it is known already. */
export const emptyMqttDraft = (serverId: number | null): MqttDeviceDraft =>
  markedEmpty({
    ...NEW_GENERAL,
    discoveryId: null,
    serverId,
    availability: null,
    states: [],
    events: [],
    actions: [],
  });

/** The message with each text that may hold an input rewritten. */
export const rewrittenMqttRequest = (
  request: DraftMqttRequest,
  rewrite: (text: string) => string,
): DraftMqttRequest => ({
  ...request,
  topic: rewrite(request.topic),
  payload: rewrite(request.payload),
  reply: request.reply && { ...request.reply, topic: rewrite(request.reply.topic) },
});

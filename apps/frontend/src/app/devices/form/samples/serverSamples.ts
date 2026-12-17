import type { MqttExplorerLiveMessage } from '../../../../utils/live-updates/types';
import { payloadText } from '../../../mqtt/explorer/payload';
import { payloadValues, type PayloadValue } from '../../../mqtt/explorer/payloadValues';

// What the device form saw on one MQTT server while it was open. Kept in memory only, and bounded: a busy broker
// must not make the page grow without end.

/** Topics kept per server; the one seen longest ago goes first. */
export const MAX_TOPICS = 500;
/** Messages kept per topic. */
export const MAX_PAYLOADS = 5;

export interface PayloadSample {
  /** The message as it was sent. */
  text: string;
  /** The whole message, then the values of a JSON message, decoded once when it arrived. */
  values: readonly PayloadValue[];
  receivedAt: number;
}

export interface TopicSamples {
  topic: string;
  /** Newest first; empty when only binary or cut-off messages came. */
  payloads: readonly PayloadSample[];
}

export interface ServerSamples {
  /** In the order the topics were last seen: the most recent one last. */
  topics: ReadonlyMap<string, TopicSamples>;
}

export const NO_SAMPLES: ServerSamples = { topics: new Map() };

interface Limits {
  maxTopics: number;
  maxPayloads: number;
}

const LIMITS: Limits = { maxTopics: MAX_TOPICS, maxPayloads: MAX_PAYLOADS };

function payloadsAfter(
  previous: readonly PayloadSample[],
  message: MqttExplorerLiveMessage,
  maxPayloads: number,
): readonly PayloadSample[] {
  const text = payloadText(message.payload, message.truncated);
  // A binary or cut-off message still names its topic, but has no values to offer.
  if (text === null) return previous;
  const sample = { text, values: payloadValues(text), receivedAt: message.receivedAt };
  return [sample, ...previous].slice(0, maxPayloads);
}

/** The samples with a batch of messages (oldest first) added; the same object when the batch is empty. */
export function withMessages(
  samples: ServerSamples,
  messages: readonly MqttExplorerLiveMessage[],
  { maxTopics, maxPayloads }: Limits = LIMITS,
): ServerSamples {
  if (messages.length === 0) return samples;
  const topics = new Map(samples.topics);
  for (const message of messages) {
    const previous = topics.get(message.topic)?.payloads ?? [];
    // Deleting first moves the topic to the end: the most recently seen.
    topics.delete(message.topic);
    topics.set(message.topic, { topic: message.topic, payloads: payloadsAfter(previous, message, maxPayloads) });
  }
  for (const topic of topics.keys()) {
    if (topics.size <= maxTopics) break;
    topics.delete(topic);
  }
  return { topics };
}

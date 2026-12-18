import type { MqttExplorerLiveMessage } from '../../../../utils/live-updates/types';
import { payloadText } from '../../../mqtt/explorer/payload';
import { payloadValues, type PayloadValue } from '../../../mqtt/explorer/payloadValues';

// What the device form saw on one MQTT server while it was open. Kept in memory only, and bounded: a busy broker
// must not make the page grow without end.

/** Topics kept per server; the one seen longest ago goes first. */
export const MAX_TOPICS = 500;
/** Messages kept per topic. */
export const MAX_PAYLOADS = 5;
/** Messages of more bytes only name their topic: a device's state or event message is far shorter. */
export const MAX_TEXT = 16 * 1024;
/** Characters of message text kept per server, over all its topics; the topics seen longest ago go first. */
export const MAX_SERVER_TEXT = 2 * 1024 * 1024;

export interface PayloadSample {
  /** The message as it was sent. */
  text: string;
  /** The whole message, then the values of a JSON message, decoded once when it arrived. */
  values: readonly PayloadValue[];
  receivedAt: number;
}

export interface TopicSamples {
  topic: string;
  /** Newest first; empty when only binary, cut-off or very long messages came. */
  payloads: readonly PayloadSample[];
  /** Characters of text in its payloads. */
  size: number;
}

export interface ServerSamples {
  /** In the order the topics were last seen: the most recent one last. */
  topics: ReadonlyMap<string, TopicSamples>;
  /** Characters of text in all its topics. */
  size: number;
}

export const NO_SAMPLES: ServerSamples = { topics: new Map(), size: 0 };

interface Limits {
  maxTopics: number;
  maxPayloads: number;
  maxServerText: number;
}

const LIMITS: Limits = { maxTopics: MAX_TOPICS, maxPayloads: MAX_PAYLOADS, maxServerText: MAX_SERVER_TEXT };

/** The message decoded, or null for a binary, cut-off or very long one, which still names its topic. */
function sampleOf(message: MqttExplorerLiveMessage): PayloadSample | null {
  // Not even decoded when too long.
  const text = message.size > MAX_TEXT ? null : payloadText(message.payload, message.truncated);
  if (text === null) return null;
  return { text, values: payloadValues(text), receivedAt: message.receivedAt };
}

/** Each topic of a batch with the messages to keep from it, newest first: older ones are not even decoded. */
function newestPerTopic(messages: readonly MqttExplorerLiveMessage[], maxPayloads: number) {
  const batch = new Map<string, PayloadSample[]>();
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    const kept = batch.get(message.topic) ?? [];
    batch.set(message.topic, kept);
    if (kept.length >= maxPayloads) continue;
    const sample = sampleOf(message);
    if (sample) kept.push(sample);
  }
  // The batch map lists the newest topic first; the samples list it last.
  return [...batch].reverse();
}

const sizeOf = (payloads: readonly PayloadSample[]) => payloads.reduce((sum, { text }) => sum + text.length, 0);

/** The samples with a batch of messages (oldest first) added; the same object when the batch is empty. */
export function withMessages(
  samples: ServerSamples,
  messages: readonly MqttExplorerLiveMessage[],
  { maxTopics, maxPayloads, maxServerText }: Limits = LIMITS,
): ServerSamples {
  if (messages.length === 0) return samples;
  const topics = new Map(samples.topics);
  let size = samples.size;
  for (const [topic, newest] of newestPerTopic(messages, maxPayloads)) {
    const previous = topics.get(topic);
    const payloads = [...newest, ...(previous?.payloads ?? [])].slice(0, maxPayloads);
    const next = { topic, payloads, size: sizeOf(payloads) };
    size += next.size - (previous?.size ?? 0);
    // Deleting first moves the topic to the end: the most recently seen.
    topics.delete(topic);
    topics.set(topic, next);
  }
  for (const [topic, seen] of topics) {
    if (topics.size <= maxTopics && size <= maxServerText) break;
    topics.delete(topic);
    size -= seen.size;
  }
  return { topics, size };
}

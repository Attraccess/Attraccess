// Sends one MQTT message and, when the device answers on a topic of its own, waits for that answer.
import type { CustomDeviceReason } from '@attraccess/application-models';
import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MqttMessageEvent } from '../../../mqtt/mqtt-message.event';
import { matchesTopicFilter } from '../../../mqtt/topic-filter';

export interface MqttSend {
  serverId: number;
  topic: string;
  payload: string;
  /** Null: the defaults of the server. */
  qos: number | null;
  retain: boolean | null;
  /** Whether to wait until the broker took the message. */
  acknowledged: boolean;
  /** For the broker; null: no limit. */
  timeoutSeconds: number | null;
}

export interface MqttReply {
  topic: string;
  payload: unknown;
}

export type MqttOutcome =
  | { kind: 'sent' }
  | { kind: 'replied'; reply: MqttReply }
  /** Nothing was sent. */
  | { kind: 'unreachable'; reason: CustomDeviceReason }
  /** It may have been sent and done. */
  | { kind: 'unknown'; reason: CustomDeviceReason };

const nameOf = (error: unknown) => (error instanceof Error ? error.name : '');
const messageOf = (error: unknown) => (error instanceof Error ? error.message : '');

@Injectable()
export class MqttExchangeService {
  private readonly logger = new Logger(MqttExchangeService.name);
  /** The exchange in progress per server and reply topic; later ones on the same topic wait for it. */
  private readonly exchanges = new Map<string, Promise<unknown>>();

  constructor(
    private readonly client: MqttClientService,
    private readonly events: EventEmitter2,
  ) {}

  /** Never throws. */
  async send({
    serverId,
    topic,
    payload,
    qos,
    retain,
    acknowledged,
    timeoutSeconds,
  }: MqttSend): Promise<Exclude<MqttOutcome, { kind: 'replied' }>> {
    try {
      await this.client.publish(
        serverId,
        topic,
        payload,
        { qos: (qos ?? undefined) as 0 | 1 | 2 | undefined, retain: retain ?? undefined },
        { awaitAcknowledgement: acknowledged, acknowledgementTimeoutSeconds: timeoutSeconds ?? undefined },
      );
      return { kind: 'sent' };
    } catch (error) {
      if (nameOf(error) === 'MqttAcknowledgementTimeoutError') return { kind: 'unknown', reason: 'timeout' };
      // The message was handed to a connection that then ended.
      if (messageOf(error) === 'Connection closed') return { kind: 'unknown', reason: 'connection_lost' };
      return { kind: 'unreachable', reason: 'broker_disconnected' };
    }
  }

  /**
   * Devices such as Tasmota put nothing in a reply that names the command it answers. Two requests on the same reply
   * topic at once would both take the first reply, so they run one after another. Never throws.
   */
  async ask(send: MqttSend, replyTopic: string, replySeconds: number): Promise<MqttOutcome> {
    const key = JSON.stringify([send.serverId, replyTopic]);
    const current = (this.exchanges.get(key) ?? Promise.resolve()).then(() =>
      this.request(send, replyTopic, replySeconds),
    );
    this.exchanges.set(key, current);
    try {
      return await current;
    } finally {
      if (this.exchanges.get(key) === current) this.exchanges.delete(key);
    }
  }

  /**
   * The listener and the subscription are in place before the message goes out: a device often answers before the
   * broker's acknowledgement arrives.
   */
  private async request(send: MqttSend, replyTopic: string, replySeconds: number): Promise<MqttOutcome> {
    const { serverId } = send;
    let sent = false;
    let timer: NodeJS.Timeout | undefined;
    let hear: (event: MqttMessageEvent) => void = () => undefined;
    const reply = new Promise<MqttOutcome>((resolve) => {
      hear = (event) => {
        if (event.serverId !== serverId || !matchesTopicFilter(replyTopic, event.topic)) return;
        // Anything before the message went out, and what the broker kept, is not the reply.
        if (!sent || event.retained) return;
        resolve({ kind: 'replied', reply: { topic: event.topic, payload: event.payload } });
      };
    });
    this.events.on(MqttMessageEvent.EVENT_NAME, hear);
    try {
      await this.client.subscribe(serverId, replyTopic, undefined, true, { kept: false });
      sent = true;
      const outcome = await this.send(send);
      if (outcome.kind !== 'sent') return outcome;
      const silence = new Promise<MqttOutcome>((resolve) => {
        timer = setTimeout(() => resolve({ kind: 'unknown', reason: 'no_reply' }), replySeconds * 1_000);
      });
      return await Promise.race([reply, silence]);
    } catch {
      return { kind: 'unreachable', reason: 'broker_disconnected' };
    } finally {
      clearTimeout(timer);
      this.events.off(MqttMessageEvent.EVENT_NAME, hear);
      await this.client.unsubscribe(serverId, replyTopic, undefined).catch((error: unknown) => {
        this.logger.warn(`Failed to unsubscribe from a reply topic on MQTT server ${serverId}: ${messageOf(error)}`);
      });
    }
  }
}

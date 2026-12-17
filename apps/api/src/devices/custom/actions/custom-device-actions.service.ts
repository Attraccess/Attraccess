// Does one action of an HTTP or MQTT device, once. What is known about it decides the outcome; nothing is sent again.
import type {
  CustomDeviceActionDefinition,
  CustomDeviceDefinition,
  CustomDeviceReason,
} from '@attraccess/application-models';
import type { DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { Injectable, Logger } from '@nestjs/common';
import { EncryptionService } from '../../../encryption/encryption.service';
import { isPublishTopic, isTopicFilter } from '../../../mqtt/topic-filter';
import { httpCall, type HttpCall } from '../http/http-call';
import { ACTION_ANSWER_BYTES, exchange, isSuccess, type HttpOutcome } from '../http/http-exchange';
import { withArguments, type ActionArguments } from '../model/action-arguments';
import { CustomDeviceRefusal } from '../model/refusal';
import { MqttExchangeService, type MqttOutcome } from '../mqtt/mqtt-exchange.service';

/** A request nobody waits for still ends. */
const DISPATCH_TIMEOUT_MS = 30_000;

type HttpRequest = Extract<CustomDeviceActionDefinition['request'], { kind: 'http' }>;
type MqttRequest = Extract<CustomDeviceActionDefinition['request'], { kind: 'mqtt' }>;

export interface CustomDeviceActionRun {
  definition: Pick<CustomDeviceDefinition, 'connections'>;
  action: CustomDeviceActionDefinition;
  given: ActionArguments;
  /** See `httpCall`. */
  keptSecrets: boolean;
}

const refused = (reason: CustomDeviceReason): DeviceActionResult => ({ outcome: 'refused', reason });

function resultOfHttp(outcome: HttpOutcome): DeviceActionResult {
  if (outcome.kind === 'answer') {
    const { status, data } = outcome;
    if (isSuccess(status)) return { outcome: 'confirmed', data };
    return { outcome: 'rejected', reason: `HTTP ${status}`, data };
  }
  return { outcome: outcome.kind === 'unknown' ? 'unconfirmed' : outcome.kind, reason: outcome.reason };
}

function resultOfMqtt(outcome: MqttOutcome): DeviceActionResult {
  if (outcome.kind === 'sent') return { outcome: 'sent' };
  if (outcome.kind === 'replied') return { outcome: 'confirmed', data: outcome.reply };
  return { outcome: outcome.kind === 'unknown' ? 'unconfirmed' : 'unreachable', reason: outcome.reason };
}

@Injectable()
export class CustomDeviceActionsService {
  private readonly logger = new Logger(CustomDeviceActionsService.name);

  constructor(
    private readonly mqtt: MqttExchangeService,
    private readonly encryption: EncryptionService,
  ) {}

  async run({ definition, action, given, keptSecrets }: CustomDeviceActionRun): Promise<DeviceActionResult> {
    try {
      const { request } = action;
      if (request.kind === 'mqtt') return await this.sendMqtt(definition, action, request, given);
      return await this.sendHttp(action, this.call(definition, request, given, keptSecrets));
    } catch (error) {
      if (error instanceof CustomDeviceRefusal) return refused(error.reason);
      throw error;
    }
  }

  private call(
    definition: Pick<CustomDeviceDefinition, 'connections'>,
    request: HttpRequest,
    given: ActionArguments,
    keptSecrets: boolean,
  ): HttpCall {
    const decrypt = (value: string) => this.encryption.decryptIfEncrypted(value) ?? '';
    return httpCall(definition, request, decrypt, given, keptSecrets);
  }

  private async sendHttp(
    { name, waitForAnswer, timeoutSeconds }: CustomDeviceActionDefinition,
    call: HttpCall,
  ): Promise<DeviceActionResult> {
    const timeoutMs = timeoutSeconds === null ? null : timeoutSeconds * 1_000;
    const options = {
      maxBytes: ACTION_ANSWER_BYTES,
      timeoutMs: waitForAnswer ? timeoutMs : (timeoutMs ?? DISPATCH_TIMEOUT_MS),
    };
    const answer = exchange(call, options).then(resultOfHttp);
    if (waitForAnswer) return answer;
    // Nobody waits for it any more. The address stays out of the log: it may hold a login.
    void answer.then(({ outcome, reason }) => {
      if (outcome !== 'confirmed') this.logger.warn(`The action "${name}" was sent and failed: ${reason}`);
    });
    return { outcome: 'sent' };
  }

  private async sendMqtt(
    { connections }: Pick<CustomDeviceDefinition, 'connections'>,
    { waitForAnswer, timeoutSeconds }: CustomDeviceActionDefinition,
    { connectionId, topic, payload, qos, retain, reply }: MqttRequest,
    given: ActionArguments,
  ): Promise<DeviceActionResult> {
    const connection = connections.find(({ id }) => id === connectionId);
    const to = withArguments(topic, given);
    // An argument may leave it empty: then there is no reply to wait for.
    const replyTopic = (reply && withArguments(reply.topic, given).trim()) || null;
    if (connection?.kind !== 'mqtt') return refused('address_invalid');
    if (!isPublishTopic(to) || (replyTopic !== null && !isTopicFilter(replyTopic))) return refused('topic_invalid');
    const send = {
      serverId: connection.serverId,
      topic: to,
      payload: withArguments(payload, given),
      qos,
      retain,
      acknowledged: waitForAnswer,
      timeoutSeconds,
    };
    if (reply && replyTopic !== null) return resultOfMqtt(await this.mqtt.ask(send, replyTopic, reply.timeoutSeconds));
    return resultOfMqtt(await this.mqtt.send(send));
  }
}

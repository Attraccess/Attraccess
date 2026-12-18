// Does one action of an MQTT device, once. What is known about it decides the outcome; nothing is sent again.
import type { MqttDeviceAction, MqttDeviceDefinition } from '@attraccess/application-models';
import type { DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { isPublishTopic, isTopicFilter } from '../../../mqtt/topic-filter';
import { withArguments, type ActionArguments } from '../model/action-arguments';
import { MqttExchangeService, type MqttOutcome } from '../mqtt/mqtt-exchange.service';

export interface MqttDeviceActionRun {
  definition: Pick<MqttDeviceDefinition, 'serverId'>;
  action: MqttDeviceAction;
  given: ActionArguments;
}

function resultOfMqtt(outcome: MqttOutcome): DeviceActionResult {
  if (outcome.kind === 'sent') return { outcome: 'sent' };
  if (outcome.kind === 'replied') return { outcome: 'confirmed', data: outcome.reply };
  return { outcome: outcome.kind === 'unknown' ? 'unconfirmed' : 'unreachable', reason: outcome.reason };
}

@Injectable()
export class MqttDeviceActionsService {
  constructor(private readonly mqtt: MqttExchangeService) {}

  async run({
    definition: { serverId },
    action: {
      waitForAnswer,
      timeoutSeconds,
      request: { topic, payload, qos, retain, reply },
    },
    given,
  }: MqttDeviceActionRun): Promise<DeviceActionResult> {
    const to = withArguments(topic, given);
    // An argument may leave it empty: then there is no reply to wait for.
    const replyTopic = (reply && withArguments(reply.topic, given).trim()) || null;
    if (!isPublishTopic(to) || (replyTopic !== null && !isTopicFilter(replyTopic))) {
      return { outcome: 'refused', reason: 'topic_invalid' };
    }
    const send = {
      serverId,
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

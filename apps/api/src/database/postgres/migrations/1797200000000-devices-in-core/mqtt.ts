// The old MQTT nodes as actions and events of a device.
import { ActionArguments } from './action-arguments';
import type { DeviceBuilder } from './device-builder';
import type { Data } from './flows';
import type { NewAction } from './http-request';
import { commandWord, shortText } from './names';
import {
  booleanSetting,
  InvalidSettingError,
  invalid,
  isDispatch,
  numberSetting,
  templateSetting,
  textSetting,
} from './settings';
import { splitTemplate } from './split-template';

const DEFAULT_REPLY_SECONDS = 10;
const QOS = { min: 0, max: 2 };
type Qos = 0 | 1 | 2 | null;

function serverOf({ serverId }: Data, servers: ReadonlySet<number>): number {
  if (typeof serverId === 'number' && servers.has(serverId)) return serverId;
  const known = typeof serverId === 'number' || typeof serverId === 'string' ? serverId : null;
  throw new InvalidSettingError({
    field: 'serverId',
    expression: null,
    code: 'missing_mqtt_server',
    details: { serverId: known },
  });
}

function requiredTopic(data: Data): string {
  const topic = textSetting(data, 'topic');
  if (topic === '') throw invalid('topic', 'The topic is missing');
  return topic;
}

function actionName(topic: string, payload: string): string {
  const what = payload.trim() === '' ? 'an empty message' : commandWord(payload);
  return `Publish ${what === null ? '' : `${what} `}to ${shortText(topic, 100)}`;
}

export function addMqttAction(device: DeviceBuilder, data: Data, servers: ReadonlySet<number>): NewAction {
  const serverId = serverOf(data, servers);
  const topic = requiredTopic(data);
  const payload = textSetting(data, 'payload');
  const args = new ActionArguments();
  const replyTopic = splitTemplate(textSetting(data, 'responseTopic').trim());
  const request = {
    kind: 'mqtt' as const,
    topic: args.fill(splitTemplate(topic), 'Topic'),
    payload: args.fill(templateSetting(data, 'payload'), 'Message'),
    qos: numberSetting(data, 'qos', QOS) as Qos,
    retain: booleanSetting(data, 'retain'),
    reply:
      replyTopic.length === 0
        ? null
        : {
            topic: args.fill(replyTopic, 'Reply topic'),
            timeoutSeconds: numberSetting(data, 'responseTimeoutSeconds', { min: 1 }) ?? DEFAULT_REPLY_SECONDS,
          },
  };
  const timeoutSeconds = numberSetting(data, 'acknowledgementTimeoutSeconds', { min: 0 }) || null;
  if (args.tooMany) throw invalid(null, 'The node uses too many different expressions');
  const connectionId = device.mqttConnection(serverId);
  const key =
    connectionId &&
    device.action(actionName(topic, payload), {
      arguments: args.definitions(),
      request: { ...request, connectionId },
      waitForAnswer: !isDispatch(data),
      timeoutSeconds,
    });
  return { key, arguments: args };
}

/** The event of a message; null when the device cannot take another one. `qosField`: the trigger has none. */
export function addMqttEvent(
  device: DeviceBuilder,
  data: Data,
  servers: ReadonlySet<number>,
  qosField: 'subscribeQos' | null,
): string | null {
  const serverId = serverOf(data, servers);
  const topic = requiredTopic(data);
  const qos = (qosField && numberSetting(data, qosField, QOS)) as Qos;
  const connectionId = device.mqttConnection(serverId);
  return (
    connectionId &&
    device.event(`Message on ${shortText(topic, 150)}`, {
      connectionId,
      topic,
      qos,
      includeRetained: true,
      match: null,
    })
  );
}

// What an MQTT device must fulfil beyond its format.
import type { MqttDeviceAction, MqttDeviceDefinition } from '@attraccess/application-models';
import { isPublishTopic, isTopicFilter } from '../../../mqtt/topic-filter';
import { argumentsIn } from './action-arguments';
import { Check, usesOnlyDeclared, type Place } from './definition-check';
import type { DefinitionIssue } from './definition-issue';

const NO_WILDCARDS = 'Enter one topic without + and #.';
const BAD_FILTER = 'Use + and # only for whole levels, and # only at the end.';

function checkAction(check: Check, { request, arguments: declared }: MqttDeviceAction, at: Place): void {
  const uses = usesOnlyDeclared(check, declared, [...at, 'request']);
  for (const field of ['topic', 'payload'] as const) uses(request[field], [field]);
  uses(request.reply?.topic ?? null, ['reply', 'topic']);
  const isOpen = (text: string) => argumentsIn(text).length > 0;
  check.require(isOpen(request.topic) || isPublishTopic(request.topic), [...at, 'request', 'topic'], NO_WILDCARDS);
  const reply = request.reply?.topic;
  if (reply !== undefined && !isOpen(reply)) {
    check.require(isTopicFilter(reply.trim()), [...at, 'request', 'reply', 'topic'], BAD_FILTER);
  }
  check.argumentDefaults(declared, at);
}

export function checkMqttDefinition(
  { serverId, availability, states, events, actions }: MqttDeviceDefinition,
  /** The MQTT servers that exist. */
  servers: ReadonlySet<number>,
): DefinitionIssue[] {
  const check = new Check();
  check.require(servers.has(serverId), ['serverId'], 'This server does not exist.');
  if (availability) {
    check.require(isPublishTopic(availability.topic), ['availability', 'topic'], NO_WILDCARDS);
    check.valuePath(availability.path, ['availability', 'path']);
    check.require(
      availability.online !== availability.offline,
      ['availability', 'offline'],
      'Online and offline must be different.',
    );
  }
  states.forEach((state, index) => {
    check.valuePath(state.path, ['states', index, 'path']);
    check.enumOptions(state, ['states', index]);
    check.require(isPublishTopic(state.source.topic), ['states', index, 'source', 'topic'], NO_WILDCARDS);
  });
  events.forEach(({ topic, match }, index) => {
    check.require(isTopicFilter(topic), ['events', index, 'topic'], BAD_FILTER);
    check.valuePath(match?.path ?? null, ['events', index, 'match', 'path']);
  });
  actions.forEach((action, index) => {
    checkAction(check, action, ['actions', index]);
    check.setStates(action, states, ['actions', index]);
  });
  return check.issues;
}

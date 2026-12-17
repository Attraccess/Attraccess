// What a definition must fulfil beyond its format, so that nobody saves a device that can never work.
import type {
  CustomDeviceActionDefinition,
  CustomDeviceDefinition,
  CustomDeviceHeader,
  CustomDeviceHttpRequest,
  CustomDeviceKind,
} from '@attraccess/application-models';
import { isPublishTopic, isTopicFilter } from '../../../mqtt/topic-filter';
import { argumentsIn } from './action-arguments';
import { originOf } from './http-address';
import type { DefinitionIssue } from './secrets';
import { pathSteps } from './value-path';

type Place = (string | number)[];

const NO_WILDCARDS = 'Enter one topic without + and #.';
const BAD_FILTER = 'Use + and # only for whole levels, and # only at the end.';
const BAD_PATH = 'Enter a place such as ENERGY.Power or sensors[0].value.';
const FULL_ADDRESS = 'Enter a full address such as http://192.168.1.20/status, or choose a connection.';
const LOGIN_IN_ADDRESS = 'Do not put a login into the address. Enter it in a connection.';

const ONLY_HTTP = 'An HTTP device works over HTTP only.';
const ONLY_MQTT = 'An MQTT device works over MQTT only.';
const NO_AVAILABILITY = 'An HTTP device cannot say itself whether it is online. Remove it.';
const NO_EVENTS = 'An HTTP device has no events. Remove it, or make an MQTT device.';
const ONE_SERVER = 'An MQTT device uses one MQTT server.';
const NEEDS_SERVER = 'Choose the MQTT server of the device.';

const USER_INFO = /^\s*[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i;

/** Collects the issues of one definition. */
class Check {
  readonly issues: DefinitionIssue[] = [];

  add(path: Place, message: string): void {
    this.issues.push({ path, message });
  }

  require(holds: boolean, path: Place, message: string): void {
    if (!holds) this.add(path, message);
  }

  valuePath(path: string | null, at: Place): void {
    this.require(pathSteps(path ?? '') !== null, at, BAD_PATH);
  }

  headers(headers: readonly CustomDeviceHeader[], at: Place): void {
    headers.forEach(({ value, secret }, index) =>
      this.require(secret || value !== null, [...at, 'headers', index, 'value'], 'Enter a value.'),
    );
  }

  request({ connectionId, path, headers }: CustomDeviceHttpRequest, at: Place): void {
    this.headers(headers, at);
    if (connectionId !== null) return;
    if (USER_INFO.test(path)) this.add([...at, 'path'], LOGIN_IN_ADDRESS);
    // An action may take the whole address from an argument.
    else if (!/^\s*\{\{/.test(path)) {
      this.require(/^\s*https?:\/\//i.test(path) && originOf(path) !== null, [...at, 'path'], FULL_ADDRESS);
    }
  }
}

function checkAction(check: Check, { request, arguments: declared }: CustomDeviceActionDefinition, at: Place): void {
  const known = new Set(declared.map(({ key }) => key));
  const uses = (text: string | null, field: Place) => {
    const unknown = argumentsIn(text ?? '').find((key) => !known.has(key));
    if (unknown !== undefined) check.add([...at, 'request', ...field], `The action has no argument "${unknown}".`);
  };
  if (request.kind === 'http') {
    check.request(request, [...at, 'request']);
    for (const field of ['method', 'path', 'body'] as const) uses(request[field], [field]);
    request.headers.forEach(({ value, secret }, index) => uses(secret ? null : value, ['headers', index, 'value']));
    return;
  }
  for (const field of ['topic', 'payload'] as const) uses(request[field], [field]);
  uses(request.reply?.topic ?? null, ['reply', 'topic']);
  const isOpen = (text: string) => argumentsIn(text).length > 0;
  check.require(isOpen(request.topic) || isPublishTopic(request.topic), [...at, 'request', 'topic'], NO_WILDCARDS);
  const reply = request.reply?.topic;
  if (reply !== undefined && !isOpen(reply)) {
    check.require(isTopicFilter(reply.trim()), [...at, 'request', 'reply', 'topic'], BAD_FILTER);
  }
  declared.forEach((argument, index) => {
    if (argument.type !== 'choice' || argument.default === null) return;
    const isChoice = argument.options.some(({ value }) => value === argument.default);
    check.require(isChoice, [...at, 'arguments', index, 'default'], 'This is none of the choices.');
  });
}

/** What the kind forbids: HTTP devices have nothing MQTT, MQTT devices nothing HTTP and exactly one server. */
function checkKind(check: Check, kind: CustomDeviceKind, definition: CustomDeviceDefinition): void {
  const only = kind === 'http' ? ONLY_HTTP : ONLY_MQTT;
  definition.connections.forEach((connection, index) =>
    check.require(connection.kind === kind, ['connections', index, 'kind'], only),
  );
  definition.states.forEach(({ source }, index) =>
    check.require(source.kind === kind, ['states', index, 'source', 'kind'], only),
  );
  definition.actions.forEach(({ request }, index) =>
    check.require(request.kind === kind, ['actions', index, 'request', 'kind'], only),
  );
  if (kind === 'http') {
    if (definition.availability) check.add(['availability'], NO_AVAILABILITY);
    definition.events.forEach((_event, index) => check.add(['events', index], NO_EVENTS));
    return;
  }
  const servers = definition.connections.filter((connection) => connection.kind === 'mqtt');
  if (servers.length === 0) check.add(['connections'], NEEDS_SERVER);
  if (servers.length > 1) check.add(['connections', definition.connections.indexOf(servers[1])], ONE_SERVER);
}

export function checkDefinition(
  kind: CustomDeviceKind,
  definition: CustomDeviceDefinition,
  /** The MQTT servers that exist. */
  servers: ReadonlySet<number>,
): DefinitionIssue[] {
  const check = new Check();
  checkKind(check, kind, definition);
  definition.connections.forEach((connection, index) => {
    if (connection.kind === 'http') check.headers(connection.headers, ['connections', index]);
    else {
      check.require(
        servers.has(connection.serverId),
        ['connections', index, 'serverId'],
        'This server does not exist.',
      );
    }
  });
  const { availability } = definition;
  if (availability) {
    check.require(isPublishTopic(availability.topic), ['availability', 'topic'], NO_WILDCARDS);
    check.valuePath(availability.path, ['availability', 'path']);
    check.require(
      availability.online !== availability.offline,
      ['availability', 'offline'],
      'Online and offline must be different.',
    );
  }
  definition.states.forEach(({ source, path, type, options }, index) => {
    check.valuePath(path, ['states', index, 'path']);
    check.require(type !== 'enum' || options.length > 0, ['states', index, 'options'], 'Enter at least one choice.');
    if (source.kind === 'http') check.request(source, ['states', index, 'source']);
    else check.require(isPublishTopic(source.topic), ['states', index, 'source', 'topic'], NO_WILDCARDS);
  });
  definition.events.forEach(({ topic, match }, index) => {
    check.require(isTopicFilter(topic), ['events', index, 'topic'], BAD_FILTER);
    check.valuePath(match?.path ?? null, ['events', index, 'match', 'path']);
  });
  definition.actions.forEach((action, index) => checkAction(check, action, ['actions', index]));
  return check.issues;
}

import {
  HttpDeviceDefinitionSchema,
  MqttDeviceDefinitionSchema,
  type CustomDeviceArgument,
  type CustomDeviceHeader,
  type CustomDeviceLogin,
  type CustomDeviceProviderKey,
  type HttpDeviceConnection,
  type HttpDeviceDefinition,
  type HttpDeviceRequest,
  type MqttDeviceDefinition,
} from '@attraccess/application-models';
import type {
  DeviceDraft,
  DraftAction,
  DraftArgument,
  DraftConnection,
  DraftHttpRequest,
  DraftLogin,
  DraftState,
} from './draft';
import { newUid } from './draft';
import { newArgument, newHeader, NO_LOGIN } from './newItems';

interface DraftOrigin {
  kind: CustomDeviceProviderKey;
  name: string;
  /** The definition as the API or a template gave it. */
  definition: unknown;
  /** Where the server keeps a secret, such as `connections.0.login.password`. */
  storedSecrets?: readonly string[];
  /** Flows may use it already, so its keys stay. */
  isSaved: boolean;
}

/** Fills the form from a stored device, a template or a device that was found. */
export function draftOf({ kind, name, definition: given, storedSecrets = [], isSaved }: DraftOrigin): DeviceDraft {
  return kind === 'mqtt'
    ? mqttDraftOf(name, MqttDeviceDefinitionSchema.parse(given), isSaved)
    : httpDraftOf(name, HttpDeviceDefinitionSchema.parse(given), storedSecrets, isSaved);
}

/** The ID of the one connection of an MQTT device in the form: the server it uses. */
const MQTT_CONNECTION = 'mqtt';

function mqttDraftOf(name: string, definition: MqttDeviceDefinition, isSaved: boolean): DeviceDraft {
  const connectionId = MQTT_CONNECTION;
  const keyed = (item: { key: string; name: string }) => ({
    uid: newUid(),
    key: item.key,
    name: item.name,
    isSaved,
    hasOwnKey: true,
  });
  return {
    name,
    type: definition.type,
    model: definition.model ?? '',
    discoveryId: definition.discoveryId,
    connections: [{ uid: newUid(), id: connectionId, kind: 'mqtt', serverId: definition.serverId }],
    availability: definition.availability && {
      ...definition.availability,
      connectionId,
      path: definition.availability.path ?? '',
    },
    states: definition.states.map((item) => ({
      ...item,
      ...keyed(item),
      source: { ...item.source, kind: 'mqtt', connectionId },
      path: item.path ?? '',
      unit: item.unit ?? '',
      onValue: item.onValue ?? '',
      offValue: item.offValue ?? '',
      options: item.options.map(({ value = '', name: label, match }) => ({
        uid: newUid(),
        value,
        name: label,
        match,
        isSaved,
      })),
    })),
    events: definition.events.map((item) => ({
      ...item,
      ...keyed(item),
      connectionId,
      match: item.match && { value: item.match.value, path: item.match.path ?? '' },
    })),
    actions: definition.actions.map((item) => ({
      ...item,
      ...keyed(item),
      arguments: item.arguments.map((argument) => ({ ...argumentOf(argument), ...keyed(argument) })),
      request: { ...item.request, kind: 'mqtt', connectionId },
    })),
  };
}

function httpDraftOf(
  name: string,
  definition: HttpDeviceDefinition,
  storedSecrets: readonly string[],
  isSaved: boolean,
): DeviceDraft {
  const isStored = (path: string) => storedSecrets.includes(path);

  const headers = (list: readonly CustomDeviceHeader[], at: string) =>
    list.map((header, index) => newHeader(header, isStored(`${at}.headers.${index}.value`)));
  const keyed = (item: { key: string; name: string }) => ({
    uid: newUid(),
    key: item.key,
    name: item.name,
    isSaved,
    hasOwnKey: true,
  });
  const request = (item: HttpDeviceRequest, at: string): DraftHttpRequest => ({
    ...item,
    kind: 'http',
    connectionId: item.connectionId ?? null,
    headers: headers(item.headers, at),
  });

  const loginOf = (login: CustomDeviceLogin, at: string): DraftLogin => ({
    ...NO_LOGIN,
    ...login,
    isPasswordStored: isStored(`${at}.login.password`),
    isTokenStored: isStored(`${at}.login.token`),
  });
  const connection = (item: HttpDeviceConnection, index: number): DraftConnection => {
    const at = `connections.${index}`;
    return { uid: newUid(), ...item, kind: 'http', login: loginOf(item.login, at), headers: headers(item.headers, at) };
  };

  const state = (item: HttpDeviceDefinition['states'][number], index: number): DraftState => ({
    ...item,
    ...keyed(item),
    source: { ...request(item.source, `states.${index}.source`), pollSeconds: item.source.pollSeconds },
    path: item.path ?? '',
    unit: item.unit ?? '',
    onValue: item.onValue ?? '',
    offValue: item.offValue ?? '',
    options: item.options.map(({ value = '', name: label, match }) => ({
      uid: newUid(),
      value,
      name: label,
      match,
      isSaved,
    })),
  });

  const action = (item: HttpDeviceDefinition['actions'][number], index: number): DraftAction => ({
    ...item,
    ...keyed(item),
    arguments: item.arguments.map((argument) => ({ ...argumentOf(argument), ...keyed(argument) })),
    request: request(item.request, `actions.${index}.request`),
  });

  return {
    name,
    type: definition.type,
    model: definition.model ?? '',
    discoveryId: null,
    connections: definition.connections.map(connection),
    availability: null,
    states: definition.states.map(state),
    events: [],
    actions: definition.actions.map(action),
  };
}

function argumentOf(argument: CustomDeviceArgument): DraftArgument {
  const base = { ...newArgument([]), required: argument.required, type: argument.type };
  switch (argument.type) {
    case 'text':
      return { ...base, multiline: argument.multiline, textDefault: argument.default ?? '' };
    case 'number':
      return {
        ...base,
        min: argument.min,
        max: argument.max,
        step: argument.step,
        unit: argument.unit ?? '',
        numberDefault: argument.default,
      };
    case 'duration':
      return { ...base, min: argument.min, max: argument.max, numberDefault: argument.default };
    case 'boolean':
      return { ...base, booleanDefault: argument.default };
    case 'choice':
      return {
        ...base,
        options: argument.options.map((option) => ({ uid: newUid(), ...option })),
        textDefault: argument.default ?? '',
      };
    case 'color':
      return { ...base, textDefault: argument.default ?? '' };
  }
}

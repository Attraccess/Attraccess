import {
  CustomDeviceDefinitionSchema,
  type CustomDeviceArgument,
  type CustomDeviceConnection,
  type CustomDeviceDefinition,
  type CustomDeviceHeader,
  type CustomDeviceHttpRequest,
  type CustomDeviceLogin,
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
  name: string;
  /** The definition as the API or a template gave it. */
  definition: unknown;
  /** Where the server keeps a secret, such as `connections.0.login.password`. */
  storedSecrets?: readonly string[];
  /** Flows may use it already, so its keys stay. */
  isSaved: boolean;
}

/** Fills the form from a stored device, a template or a device that was found. */
export function draftOf({ name, definition: given, storedSecrets = [], isSaved }: DraftOrigin): DeviceDraft {
  const definition = CustomDeviceDefinitionSchema.parse(given);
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
  const request = (item: CustomDeviceHttpRequest, at: string): DraftHttpRequest => ({
    ...item,
    connectionId: item.connectionId ?? null,
    headers: headers(item.headers, at),
  });

  const loginOf = (login: CustomDeviceLogin, at: string): DraftLogin => ({
    ...NO_LOGIN,
    ...login,
    isPasswordStored: isStored(`${at}.login.password`),
    isTokenStored: isStored(`${at}.login.token`),
  });
  const connection = (item: CustomDeviceConnection, index: number): DraftConnection => {
    const at = `connections.${index}`;
    if (item.kind === 'mqtt') return { uid: newUid(), ...item };
    return { uid: newUid(), ...item, login: loginOf(item.login, at), headers: headers(item.headers, at) };
  };

  const state = (item: CustomDeviceDefinition['states'][number], index: number): DraftState => ({
    ...item,
    ...keyed(item),
    source:
      item.source.kind === 'http'
        ? { ...request(item.source, `states.${index}.source`), pollSeconds: item.source.pollSeconds }
        : item.source,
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

  const action = (item: CustomDeviceDefinition['actions'][number], index: number): DraftAction => ({
    ...item,
    ...keyed(item),
    arguments: item.arguments.map((argument) => ({ ...argumentOf(argument), ...keyed(argument) })),
    request: item.request.kind === 'http' ? request(item.request, `actions.${index}.request`) : item.request,
  });

  return {
    name,
    type: definition.type,
    model: definition.model ?? '',
    discoveryId: definition.discoveryId,
    connections: definition.connections.map(connection),
    availability: definition.availability && {
      ...definition.availability,
      path: definition.availability.path ?? '',
    },
    states: definition.states.map(state),
    events: definition.events.map((item) => ({
      ...item,
      ...keyed(item),
      match: item.match && { value: item.match.value, path: item.match.path ?? '' },
    })),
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

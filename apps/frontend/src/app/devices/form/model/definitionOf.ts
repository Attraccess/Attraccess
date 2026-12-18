import {
  CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
  CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS,
  type CustomDeviceProviderKey,
} from '@attraccess/application-models';
import type {
  DeviceDraft,
  DraftAction,
  DraftArgument,
  DraftHttpConnection,
  DraftHeader,
  DraftHttpRequest,
  DraftLogin,
  DraftState,
} from './draft';

type Json = Record<string, unknown>;

const orNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** Null for a secret asks the server to keep what it has; without one it answers that the secret is missing. */
const secretOf = (value: string | null): string | null => (value === '' ? null : value);

const headersOf = (headers: readonly DraftHeader[]): Json[] =>
  headers.map(({ name, value, secret }) => ({ name: name.trim(), value: secret ? secretOf(value) : value, secret }));

function loginOf({ type, username, password, token, isPasswordStored }: DraftLogin): Json {
  if (type === 'none') return { type };
  if (type === 'bearer') return { type, token: secretOf(token) };
  // A login may do without a password, so an empty one counts unless it stands in for a stored one.
  return { type, username, password: isPasswordStored ? secretOf(password) : password };
}

function connectionOf(connection: DraftHttpConnection): Json {
  return {
    id: connection.id,
    baseUrl: connection.baseUrl.trim(),
    login: loginOf(connection.login),
    headers: headersOf(connection.headers),
  };
}

const requestOf = ({ connectionId, method, path, headers, body }: DraftHttpRequest): Json => ({
  connectionId,
  method,
  path: path.trim(),
  headers: headersOf(headers),
  body,
});

/** Only what its type uses, so what was entered for another type does not come back later. */
function stateOf({ key, name, source, path, type, cumulative, ...state }: DraftState): Json {
  const isNumber = type === 'number';
  const isSwitch = type === 'boolean';
  return {
    key,
    name: name.trim(),
    source:
      source.kind === 'http'
        ? { ...requestOf(source), pollSeconds: source.pollSeconds ?? CUSTOM_DEVICE_DEFAULT_POLL_SECONDS }
        : { topic: source.topic.trim(), qos: source.qos, staleAfterMinutes: source.staleAfterMinutes },
    path: orNull(path),
    type,
    unit: isNumber ? orNull(state.unit) : null,
    factor: isNumber ? state.factor : null,
    cumulative: isNumber && cumulative,
    onValue: isSwitch ? orNull(state.onValue) : null,
    offValue: isSwitch ? orNull(state.offValue) : null,
    options:
      type === 'enum'
        ? state.options.map(({ value, name: label, match, isSaved }) => ({
            value: isSaved ? value : match,
            name: label.trim() || match.trim(),
            match,
          }))
        : [],
  };
}

function argumentOf(argument: DraftArgument): Json {
  const { type, required, min, max, numberDefault, textDefault } = argument;
  const base = { key: argument.key, name: argument.name.trim(), required, type };
  switch (type) {
    case 'text':
      return { ...base, multiline: argument.multiline, default: textDefault === '' ? null : textDefault };
    case 'number':
      return { ...base, min, max, step: argument.step, unit: orNull(argument.unit), default: numberDefault };
    case 'duration':
      return { ...base, min, max, default: numberDefault };
    case 'boolean':
      return { ...base, default: argument.booleanDefault };
    case 'choice':
      return {
        ...base,
        options: argument.options.map(({ value, name }) => ({ value, name: name.trim() || value.trim() })),
        default: textDefault === '' ? null : textDefault,
      };
    case 'color':
      return { ...base, default: orNull(textDefault) };
  }
}

function actionOf({ key, name, request, waitForAnswer, timeoutSeconds, ...action }: DraftAction): Json {
  const isMqtt = request.kind === 'mqtt';
  const reply = isMqtt && request.reply;
  return {
    key,
    name: name.trim(),
    arguments: action.arguments.map(argumentOf),
    request: isMqtt
      ? {
          topic: request.topic.trim(),
          payload: request.payload,
          qos: request.qos,
          retain: request.retain,
          reply: reply && {
            topic: reply.topic.trim(),
            timeoutSeconds: reply.timeoutSeconds ?? CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS,
          },
        }
      : requestOf(request),
    waitForAnswer,
    timeoutSeconds,
  };
}

/**
 * What is sent to the API. It may be incomplete; the API says what is missing. An HTTP device has connections and no
 * availability or events; an MQTT device has the server it uses instead of connections.
 */
export function definitionOf(draft: DeviceDraft, kind: CustomDeviceProviderKey): Json {
  const { type, model, discoveryId, connections, availability, states, events, actions } = draft;
  const common = { type, model: orNull(model), states: states.map(stateOf), actions: actions.map(actionOf) };
  if (kind === 'http') {
    const http = connections.filter((connection): connection is DraftHttpConnection => connection.kind === 'http');
    return { ...common, connections: http.map(connectionOf) };
  }
  const server = connections.find((connection) => connection.kind === 'mqtt');
  return {
    ...common,
    discoveryId,
    serverId: server?.kind === 'mqtt' ? server.serverId : null,
    availability: availability && {
      topic: availability.topic.trim(),
      path: orNull(availability.path),
      online: availability.online,
      offline: availability.offline,
    },
    events: events.map(({ key, name, topic, qos, includeRetained, match }) => ({
      key,
      name: name.trim(),
      topic: topic.trim(),
      qos,
      includeRetained,
      match: match && { path: orNull(match.path), value: match.value },
    })),
  };
}

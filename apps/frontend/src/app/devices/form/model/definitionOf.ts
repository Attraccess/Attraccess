import {
  CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
  CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS,
  type CustomDeviceKind,
} from '@attraccess/application-models';
import type {
  DeviceDraft,
  DraftAction,
  DraftArgument,
  DraftConnection,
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

function connectionOf(connection: DraftConnection): Json {
  const { id, kind } = connection;
  if (kind === 'mqtt') return { id, kind, serverId: connection.serverId };
  return {
    id,
    kind,
    baseUrl: connection.baseUrl.trim(),
    login: loginOf(connection.login),
    headers: headersOf(connection.headers),
  };
}

const requestOf = ({ connectionId, method, path, headers, body }: DraftHttpRequest): Json => ({
  kind: 'http',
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
        : { ...source, topic: source.topic.trim() },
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
          ...request,
          topic: request.topic.trim(),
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
 * What is sent to the API. It may be incomplete; the API says what is missing. Only what the kind allows is in it: an
 * HTTP device has no availability and no events, and no connection that is not HTTP.
 */
export function definitionOf(draft: DeviceDraft, kind: CustomDeviceKind): Json {
  const { type, model, discoveryId, connections, availability, states, events, actions } = draft;
  const isMqtt = kind === 'mqtt';
  return {
    type,
    model: orNull(model),
    discoveryId,
    connections: connections.filter((connection) => connection.kind === kind).map(connectionOf),
    availability:
      isMqtt && availability
        ? { ...availability, topic: availability.topic.trim(), path: orNull(availability.path) }
        : null,
    states: states.map(stateOf),
    events: (isMqtt ? events : []).map(({ key, name, connectionId, topic, qos, includeRetained, match }) => ({
      key,
      name: name.trim(),
      connectionId,
      topic: topic.trim(),
      qos,
      includeRetained,
      match: match && { path: orNull(match.path), value: match.value },
    })),
    actions: actions.map(actionOf),
  };
}

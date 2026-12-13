import {
  CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS,
  CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
  type CustomDeviceHeader,
} from '@attraccess/application-models';
import type {
  DeviceDraft,
  DraftAction,
  DraftArgument,
  DraftChoice,
  DraftConnection,
  DraftEvent,
  DraftHeader,
  DraftHttpRequest,
  DraftHttpSource,
  DraftKeyed,
  DraftLogin,
  DraftMqttRequest,
  DraftMqttSource,
  DraftState,
  DraftStateOption,
} from './draft';
import { newUid } from './draft';
import { keyFromName, newConnectionId } from './keys';

export const NO_LOGIN: DraftLogin = {
  type: 'none',
  username: '',
  password: '',
  token: null,
  isPasswordStored: false,
  isTokenStored: false,
};

export const EMPTY_DRAFT: DeviceDraft = {
  name: '',
  type: 'other',
  model: '',
  discoveryId: null,
  connections: [],
  availability: null,
  states: [],
  events: [],
  actions: [],
};

export function newConnection(kind: DraftConnection['kind'], connections: readonly DraftConnection[]): DraftConnection {
  const base = { uid: newUid(), id: newConnectionId(kind, connections) };
  return kind === 'mqtt'
    ? { ...base, kind, serverId: null }
    : { ...base, kind, baseUrl: '', login: NO_LOGIN, headers: [] };
}

export const newHeader = (
  { name, value, secret }: CustomDeviceHeader = { name: '', value: '', secret: false },
  isStored = false,
): DraftHeader => ({ uid: newUid(), name, value: value ?? null, secret, isStored });

const newKeyed = (taken: readonly DraftKeyed[], fallback: string): DraftKeyed => ({
  uid: newUid(),
  key: keyFromName(
    '',
    taken.map(({ key }) => key),
    fallback,
  ),
  name: '',
  isSaved: false,
  hasOwnKey: false,
});

const httpRequest = (connectionId: string | null): DraftHttpRequest => ({
  kind: 'http',
  connectionId,
  method: 'GET',
  path: '',
  headers: [],
  body: '',
});

/** The source of a state over this connection; null: an address of its own. */
export const sourceOver = (connection: DraftConnection | null): DraftHttpSource | DraftMqttSource =>
  connection?.kind === 'mqtt'
    ? { kind: 'mqtt', connectionId: connection.id, topic: '', qos: null, staleAfterMinutes: null }
    : { ...httpRequest(connection?.id ?? null), pollSeconds: CUSTOM_DEVICE_DEFAULT_POLL_SECONDS };

/** The request of an action over this connection; null: an address of its own. */
export const requestOver = (connection: DraftConnection | null): DraftHttpRequest | DraftMqttRequest =>
  connection?.kind === 'mqtt'
    ? { kind: 'mqtt', connectionId: connection.id, topic: '', payload: '', qos: null, retain: null, reply: null }
    : httpRequest(connection?.id ?? null);

export const newState = ({ states, connections }: DeviceDraft): DraftState => ({
  ...newKeyed(states, 'state'),
  source: sourceOver(connections[0] ?? null),
  path: '',
  type: 'boolean',
  unit: '',
  factor: null,
  onValue: '',
  offValue: '',
  options: [],
  cumulative: false,
});

export const newChoice = (): DraftChoice => ({ uid: newUid(), value: '', name: '' });

export const newStateOption = (): DraftStateOption => ({
  uid: newUid(),
  value: '',
  name: '',
  match: '',
  isSaved: false,
});

export const newEvent = ({ events }: DeviceDraft, connectionId: string): DraftEvent => ({
  ...newKeyed(events, 'event'),
  connectionId,
  topic: '',
  qos: null,
  includeRetained: false,
  match: null,
});

export const newAction = ({ actions, connections }: DeviceDraft): DraftAction => ({
  ...newKeyed(actions, 'action'),
  arguments: [],
  request: requestOver(connections[0] ?? null),
  waitForAnswer: true,
  timeoutSeconds: CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS,
});

export const newArgument = (taken: readonly DraftArgument[]): DraftArgument => ({
  ...newKeyed(taken, 'value'),
  type: 'text',
  required: true,
  multiline: false,
  min: null,
  max: null,
  step: null,
  unit: '',
  options: [],
  textDefault: '',
  numberDefault: null,
  booleanDefault: null,
});

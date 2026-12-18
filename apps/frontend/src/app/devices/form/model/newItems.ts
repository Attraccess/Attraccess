import {
  CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS,
  CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
  type CustomDeviceHeader,
  type CustomDeviceProviderKey,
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

export function newConnection(kind: DraftConnection['kind'], connections: readonly DraftConnection[]): DraftConnection {
  const base = { uid: newUid(), id: newConnectionId(kind, connections) };
  return kind === 'mqtt'
    ? { ...base, kind, serverId: null }
    : { ...base, kind, baseUrl: '', login: NO_LOGIN, headers: [] };
}

const emptyDrafts = new WeakSet<DeviceDraft>();

/** A device of this kind that nothing was entered for: its one connection is there to be filled in. */
export function emptyDraftOf(kind: CustomDeviceProviderKey, serverId: number | null = null): DeviceDraft {
  const connection = newConnection(kind, []);
  const draft: DeviceDraft = {
    name: '',
    type: 'other',
    model: '',
    discoveryId: null,
    connections: [connection.kind === 'mqtt' ? { ...connection, serverId } : connection],
    availability: null,
    states: [],
    events: [],
    actions: [],
  };
  emptyDrafts.add(draft);
  return draft;
}

/** Whether the draft was made by `emptyDraftOf`: nothing of it is a loss when it is left. */
export const isEmptyDraft = (draft: DeviceDraft): boolean => emptyDrafts.has(draft);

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

/** The source of a state of a device of this kind, over its one connection. */
export const sourceOf = (kind: CustomDeviceProviderKey, connections: readonly DraftConnection[]) =>
  kind === 'mqtt'
    ? ({
        kind: 'mqtt',
        connectionId: connections[0]?.id ?? '',
        topic: '',
        qos: null,
        staleAfterMinutes: null,
      } satisfies DraftMqttSource)
    : ({
        ...httpRequest(connections[0]?.id ?? null),
        pollSeconds: CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
      } satisfies DraftHttpSource);

/** The request of an action of a device of this kind, over its one connection. */
export const requestOf = (kind: CustomDeviceProviderKey, connections: readonly DraftConnection[]) =>
  kind === 'mqtt'
    ? ({
        kind: 'mqtt',
        connectionId: connections[0]?.id ?? '',
        topic: '',
        payload: '',
        qos: null,
        retain: null,
        reply: null,
      } satisfies DraftMqttRequest)
    : httpRequest(connections[0]?.id ?? null);

export const newState = ({ states, connections }: DeviceDraft, kind: CustomDeviceProviderKey): DraftState => ({
  ...newKeyed(states, 'state'),
  source: sourceOf(kind, connections),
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

export const newAction = ({ actions, connections }: DeviceDraft, kind: CustomDeviceProviderKey): DraftAction => ({
  ...newKeyed(actions, 'action'),
  arguments: [],
  request: requestOf(kind, connections),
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

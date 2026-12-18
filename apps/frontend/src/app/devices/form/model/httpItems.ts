import { CUSTOM_DEVICE_DEFAULT_POLL_SECONDS, type CustomDeviceHeader } from '@attraccess/application-models';
import type { DraftHeader } from './draft';
import { newUid } from './draft';
import type { DraftHttpConnection, DraftHttpRequest, DraftHttpSource, DraftLogin, HttpDeviceDraft } from './httpDraft';
import { unique } from './keys';
import { markedEmpty, NEW_GENERAL } from './newItems';

export const NO_LOGIN: DraftLogin = {
  type: 'none',
  username: '',
  password: '',
  token: null,
  isPasswordStored: false,
  isTokenStored: false,
};

export const newHeader = (
  { name, value, secret }: CustomDeviceHeader = { name: '', value: '', secret: false },
  isStored = false,
): DraftHeader => ({ uid: newUid(), name, value: value ?? null, secret, isStored });

/** Connections are only named inside the definition, so nobody has to choose their ID. */
export const newHttpConnection = (connections: readonly DraftHttpConnection[]): DraftHttpConnection => ({
  uid: newUid(),
  id: unique(
    'http',
    connections.map(({ id }) => id),
  ),
  baseUrl: '',
  login: NO_LOGIN,
  headers: [],
});

/** A request over the first address of the device; without one, to a full address. */
export const newHttpRequest = (connections: readonly DraftHttpConnection[]): DraftHttpRequest => ({
  connectionId: connections[0]?.id ?? null,
  method: 'GET',
  path: '',
  headers: [],
  body: '',
});

export const newHttpSource = (connections: readonly DraftHttpConnection[]): DraftHttpSource => ({
  ...newHttpRequest(connections),
  pollSeconds: CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
});

/** An HTTP device that nothing was entered for: its one address is there to be filled in. */
export const emptyHttpDraft = (): HttpDeviceDraft =>
  markedEmpty({ ...NEW_GENERAL, connections: [newHttpConnection([])], states: [], actions: [] });

/** The request with each text that may hold an input rewritten; a secret header stays as it is. */
export function rewrittenHttpRequest(request: DraftHttpRequest, rewrite: (text: string) => string): DraftHttpRequest {
  const header = (item: DraftHeader) =>
    item.secret || item.value === null ? item : { ...item, value: rewrite(item.value) };
  return {
    ...request,
    method: rewrite(request.method),
    path: rewrite(request.path),
    body: rewrite(request.body),
    headers: request.headers.map(header),
  };
}

/** Whether a state or action goes over the connection, so it cannot simply be removed. */
export const isConnectionUsed = ({ states, actions }: HttpDeviceDraft, connectionId: string): boolean =>
  states.some(({ source }) => source.connectionId === connectionId) ||
  actions.some(({ request }) => request.connectionId === connectionId);

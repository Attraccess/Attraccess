import { CUSTOM_DEVICE_DEFAULT_POLL_SECONDS } from '@attraccess/application-models';
import type { DraftHeader } from './draft';
import { commonDefinitionOf, type Json } from './definitionItems';
import { rewrittenHttpRequest } from './httpItems';
import type { DraftHttpConnection, DraftHttpRequest, DraftHttpSource, DraftLogin, HttpDeviceDraft } from './httpDraft';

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

const connectionOf = (connection: DraftHttpConnection): Json => ({
  id: connection.id,
  baseUrl: connection.baseUrl.trim(),
  login: loginOf(connection.login),
  headers: headersOf(connection.headers),
});

const requestOf = ({ connectionId, method, path, headers, body }: DraftHttpRequest): Json => ({
  connectionId,
  method,
  path: path.trim(),
  headers: headersOf(headers),
  body,
});

const sourceOf = (source: DraftHttpSource): Json => ({
  ...requestOf(source),
  pollSeconds: source.pollSeconds ?? CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
});

/** The `HttpDeviceDefinition` sent to the API: connections, states and actions; it has no events or availability. */
export const httpDefinitionOf = (draft: HttpDeviceDraft): Json => ({
  ...commonDefinitionOf(draft, sourceOf, requestOf, rewrittenHttpRequest),
  connections: draft.connections.map(connectionOf),
});

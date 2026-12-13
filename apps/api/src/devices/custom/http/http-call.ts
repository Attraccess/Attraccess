// The request of a state or an action as it is sent: addresses joined, arguments put in, secrets decrypted.
import type {
  CustomDeviceConnection,
  CustomDeviceDefinition,
  CustomDeviceHttpRequest,
} from '@attraccess/application-models';
import { withArguments, type ActionArguments } from '../model/action-arguments';
import { hasOpenAddress, httpConnectionOf, joinAddress } from '../model/http-address';
import { CustomDeviceRefusal } from '../model/refusal';

export interface HttpCall {
  method: string;
  url: string;
  headers: Record<string, string>;
  /** Headers that another server never gets, whatever a redirect says. */
  sensitive: string[];
  body: string;
}

export type Decrypt = (value: string) => string;

const METHOD = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/** Tab and everything printable: what a header may hold. */
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;
/** Names that say themselves that the value is a login. */
const CREDENTIAL_NAME = /authorization|cookie|token|key|secret|auth/i;

type HttpConnection = Extract<CustomDeviceConnection, { kind: 'http' }>;
type Header = { name: string; value: string; secret: boolean };

const opened = (value: string | null, decrypt: Decrypt): string => {
  if (value === null) throw new CustomDeviceRefusal('secret_missing');
  try {
    return decrypt(value);
  } catch {
    throw new CustomDeviceRefusal('secret_unreadable');
  }
};

function loginHeaders({ login }: HttpConnection, decrypt: Decrypt): Header[] {
  if (login.type === 'none') return [];
  const value =
    login.type === 'bearer'
      ? `Bearer ${opened(login.token, decrypt)}`
      : `Basic ${Buffer.from(`${login.username}:${opened(login.password, decrypt)}`).toString('base64')}`;
  return [{ name: 'Authorization', value, secret: true }];
}

const ownHeaders = (
  { headers }: Pick<CustomDeviceHttpRequest, 'headers'>,
  decrypt: Decrypt,
  given: ActionArguments,
): Header[] =>
  headers.map(({ name, value, secret }) => ({
    name,
    secret,
    value: withArguments(secret ? opened(value, decrypt) : (value ?? ''), given),
  }));

function checkedUrl(url: string, base: string | null): string {
  try {
    const { origin, protocol } = new URL(url);
    // Arguments are put into the path as they are; they must not lead a login to another server.
    const stays = base === null || origin === new URL(base).origin;
    if (stays && ['http:', 'https:'].includes(protocol)) return url;
  } catch {
    // Not an address at all.
  }
  throw new CustomDeviceRefusal('address_invalid');
}

/**
 * Throws a `CustomDeviceRefusal` when it cannot be sent. `keptSecrets`: secret values of the request come from storage
 * and an administrator fills in the arguments, so they must not choose the server the secrets go to.
 */
export function httpCall(
  definition: Pick<CustomDeviceDefinition, 'connections'>,
  request: CustomDeviceHttpRequest,
  decrypt: Decrypt,
  given: ActionArguments = {},
  keptSecrets = false,
): HttpCall {
  const connection = httpConnectionOf(definition, request.connectionId);
  if (request.connectionId !== null && !connection) throw new CustomDeviceRefusal('address_invalid');
  if (keptSecrets && hasOpenAddress(request) && request.headers.some(({ secret }) => secret)) {
    throw new CustomDeviceRefusal('secret_address_open');
  }
  const path = withArguments(request.path, given).trim();
  const url = checkedUrl(connection ? joinAddress(connection.baseUrl, path) : path, connection?.baseUrl ?? null);
  const method = withArguments(request.method, given).trim() || 'GET';
  const headers = new Map<string, Header>();
  for (const header of [
    ...(connection ? [...loginHeaders(connection, decrypt), ...ownHeaders(connection, decrypt, {})] : []),
    ...ownHeaders(request, decrypt, given),
  ]) {
    // A header of the request replaces one of the connection.
    headers.set(header.name.toLowerCase(), header);
  }
  const all = [...headers.values()];
  if (!METHOD.test(method) || all.some(({ value }) => !HEADER_VALUE.test(value))) {
    throw new CustomDeviceRefusal('request_invalid');
  }
  return {
    method: method.toUpperCase(),
    url,
    headers: Object.fromEntries(all.map(({ name, value }) => [name, value])),
    sensitive: all.filter(({ name, secret }) => secret || CREDENTIAL_NAME.test(name)).map(({ name }) => name),
    body: withArguments(request.body, given),
  };
}

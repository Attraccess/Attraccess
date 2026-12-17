// Where a request of an HTTP or MQTT device goes.
import type { CustomDeviceDefinition, CustomDeviceHttpRequest } from '@attraccess/application-models';
import { argumentsIn } from './action-arguments';

type Connections = Pick<CustomDeviceDefinition, 'connections'>;

export function httpConnectionOf({ connections }: Connections, id: string | null) {
  const connection = id === null ? undefined : connections.find((candidate) => candidate.id === id);
  return connection?.kind === 'http' ? connection : null;
}

/** Scheme, host and port at the start of a text that may still contain places for arguments. */
const START = /^\s*[a-z][a-z0-9+.-]*:\/\/(?:\{\{[^}]*\}\}|[^/?#])*/i;

/** What identifies the server a secret was entered for; for an address with arguments its text. */
export function originOf(url: string): string | null {
  const start = START.exec(url)?.[0].trim();
  if (!start) return null;
  if (argumentsIn(start).length > 0) return start.toLowerCase();
  try {
    return new URL(start).origin;
  } catch {
    return null;
  }
}

/** The server a request goes to, as far as the definition says it. */
export function requestOrigin(definition: Connections, request: CustomDeviceHttpRequest): string | null {
  const connection = httpConnectionOf(definition, request.connectionId);
  return originOf(request.connectionId === null ? request.path : (connection?.baseUrl ?? ''));
}

/** Whether an argument decides which server a request goes to. */
export const hasOpenAddress = ({ connectionId, path }: CustomDeviceHttpRequest): boolean =>
  connectionId === null && argumentsIn(START.exec(path)?.[0] ?? path).length > 0;

/**
 * A path added to the address of a connection. Whatever the path holds, it stays a path: it never changes the host.
 */
export function joinAddress(baseUrl: string, path: string): string {
  const [, base, query = ''] = /^([^?#]*)(?:\?([^#]*))?/.exec(baseUrl.trim()) as RegExpExecArray;
  const start = base.replace(/\/+$/, '');
  const own = path === '' ? base.slice(start.length) : /^[/?#]/.test(path) ? path : `/${path}`;
  if (query === '') return start + own;
  const [, before, rest] = /^([^?#]*)([^]*)$/.exec(own) as RegExpExecArray;
  return `${start}${before}?${query}${rest.replace(/^\?/, '&')}`;
}

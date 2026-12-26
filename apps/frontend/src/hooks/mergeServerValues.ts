import { isEqual, isPlainObject, union } from 'lodash-es';

/**
 * Brings newer server data into a form that is being edited: a value the user changed (it differs from what the server
 * last sent) stays, every other value follows the server. Objects are merged key by key, lists are kept or replaced as
 * a whole.
 */
export function mergeServerValues<T>(current: T, lastServer: T, nextServer: T): T {
  if (isPlainObject(current) && isPlainObject(lastServer) && isPlainObject(nextServer)) {
    const [mine, last, next] = [current, lastServer, nextServer] as Record<string, unknown>[];
    return Object.fromEntries(
      union(Object.keys(mine), Object.keys(next)).map((key) => [
        key,
        mergeServerValues(mine[key], last[key], next[key]),
      ]),
    ) as T;
  }
  return isEqual(current, lastServer) ? nextServer : current;
}

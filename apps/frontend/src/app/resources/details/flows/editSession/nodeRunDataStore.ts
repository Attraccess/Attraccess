import type { NodeRunDataByNode } from './nodeRunData';

/**
 * The run data of the open flow, read by many canvas nodes. A store rather than a context value: live log entries
 * change it many times a second, and each reader re-renders only when the part it selects changes.
 */
export interface NodeRunDataStore {
  get: () => NodeRunDataByNode;
  subscribe: (listener: () => void) => () => void;
  /** Replaces the data and tells the readers; the same object again changes nothing. */
  set: (next: NodeRunDataByNode) => void;
}

export function createNodeRunDataStore(initial: NodeRunDataByNode): NodeRunDataStore {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (next) => {
      if (next === current) return;
      current = next;
      listeners.forEach((listener) => listener());
    },
  };
}

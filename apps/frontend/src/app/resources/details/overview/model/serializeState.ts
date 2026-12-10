import { isValidElement } from 'react';

/** A comparable form of a section state: elements count by key, functions by presence. */
export function serializeState(state: unknown): string {
  return JSON.stringify(state, (_key, value) => {
    if (isValidElement(value)) return `element:${value.key ?? ''}`;
    return typeof value === 'function' ? 'function' : value;
  });
}

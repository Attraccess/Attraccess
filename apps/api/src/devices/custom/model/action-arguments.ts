import type { DeviceValue } from '@attraccess/plugins-backend-sdk';

export type ActionArguments = Readonly<Record<string, DeviceValue>>;

const PLACE = /\{\{\s*args\.([a-zA-Z][a-zA-Z0-9_-]*)\s*\}\}/g;

/**
 * Puts the arguments into a text exactly as they are: nothing is escaped, and what an argument holds is never looked at
 * again. One that was left empty is an empty text.
 */
export const withArguments = (text: string, given: ActionArguments): string =>
  text.replace(PLACE, (_place, key: string) => (Object.hasOwn(given, key) ? String(given[key]) : ''));

/** The keys of the arguments a text uses. */
export const argumentsIn = (text: string): string[] => [...text.matchAll(PLACE)].map(([, key]) => key);

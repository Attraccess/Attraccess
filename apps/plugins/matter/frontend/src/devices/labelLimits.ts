/**
 * The longest NodeLabel a device takes, in UTF-8 bytes (`MAX_NODE_LABEL_BYTES` of the contract; constantsParity.spec
 * checks it). Matter counts bytes, not characters: an umlaut takes two.
 */
export const MAX_LABEL_BYTES = 32;

const utf8 = new TextEncoder();

/** The length of a name in UTF-8 bytes, as the device counts it (the contract's `utf8Length`). */
export const labelBytes = (value: string): number => utf8.encode(value).length;

/** True when the name, without surrounding spaces, is longer than a device takes. */
export const labelTooLong = (value: string): boolean => labelBytes(value.trim()) > MAX_LABEL_BYTES;

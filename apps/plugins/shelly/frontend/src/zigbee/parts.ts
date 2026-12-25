import type { HostPart } from './api';

const CONTROLLED = /^(switch|light|cover):(\d+)$/;
/** What an output does. The settings of an input, such as `switch_type`, are actions of a part too. */
const OUTPUT_ACTIONS = new Set(['on', 'open', 'brightness']);

const inOrder = (parts: readonly HostPart[]) =>
  [...parts].sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));

/**
 * Which part of the Zigbee device stands for which part of the Shelly. Only what is certain: a single output is the
 * only one of the Zigbee device, several outputs are its endpoints in order. Anything else is left out, so its flows
 * are not changed.
 */
export function partsFor(shelly: readonly HostPart[], zigbee: readonly HostPart[]): Record<string, string> {
  const outputs = inOrder(shelly.filter((part) => CONTROLLED.test(part.key)));
  const offered = inOrder(zigbee.filter((part) => part.actions.some(({ key }) => OUTPUT_ACTIONS.has(key))));
  if (outputs.length !== offered.length) return {};
  // Of several, the main part has no number that says which one it is.
  if (offered.length > 1 && offered.some((part) => part.key === 'main')) return {};
  return Object.fromEntries(outputs.map((part, index) => [part.key, offered[index].key]));
}

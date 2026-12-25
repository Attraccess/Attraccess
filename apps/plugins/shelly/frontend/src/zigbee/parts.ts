import type { HostPart } from './api';

const CONTROLLED = /^(switch|light|cover):(\d+)$/;

/**
 * Which part of the Zigbee device stands for which part of the Shelly. Only what is certain: one output is the device's
 * main part, several outputs are its endpoints in order. Anything else is left out, so its flows are not changed.
 */
export function partsFor(shelly: readonly HostPart[], zigbee: readonly HostPart[]): Record<string, string> {
  const outputs = shelly
    .filter((part) => CONTROLLED.test(part.key))
    .sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  const endpoints = zigbee
    .filter((part) => part.key !== 'main' && part.actions.length > 0)
    .sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  if (outputs.length === 1 && endpoints.length === 0) return { [outputs[0].key]: 'main' };
  if (outputs.length > 1 && outputs.length === endpoints.length) {
    return Object.fromEntries(outputs.map((part, index) => [part.key, endpoints[index].key]));
  }
  return {};
}

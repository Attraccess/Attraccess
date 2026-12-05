// Booleans and small numbers: On/Off, contact, occupancy, level, and reachability combined with node health.
import { known, reported, scaledInteger, toInteger, unknown, type ValueNormalizer } from './values';

/** Occupancy is a bitmap (bit 0: occupied). The sidecar sends a number or matter.js's `{ occupied }` object. */
export const occupancyValue: ValueNormalizer = reported((raw) => {
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const occupied = (raw as { occupied?: unknown }).occupied;
    return typeof occupied === 'boolean' ? known(occupied) : unknown('malformed');
  }
  const integer = toInteger(raw);
  if (integer === null || integer < 0n || integer > 0xffn) return unknown('malformed');
  return known((integer & 1n) === 1n);
});

export const levelValue: ValueNormalizer = reported((raw) => scaledInteger(raw, 1, { min: 0n, max: 254n }));

/** Health states in which the node cannot be reached, whatever its Reachable attribute last said. */
const LOST: ReadonlySet<string> = new Set(['unreachable', 'detached']);
const ALIVE: ReadonlySet<string> = new Set(['reachable', 'sleeping']);

/**
 * The Reachable attribute combined with node health: a lost node is unreachable; otherwise the attribute decides,
 * and without one the node's health does.
 */
export const reachableValue: ValueNormalizer = (raw, _read, { health }) => {
  if (health && LOST.has(health.state)) return known(false);
  if (typeof raw === 'boolean') return known(raw);
  if (raw !== undefined && raw !== null) return unknown('malformed');
  if (health && ALIVE.has(health.state)) return known(true);
  return unknown(raw === null ? 'null_from_device' : 'not_reported');
};

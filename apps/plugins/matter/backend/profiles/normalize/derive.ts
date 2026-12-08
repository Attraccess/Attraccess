// The derived values of the manifest (`derive`), bound by name: values that come from the node's health, a feature bit
// or what the plugin observed on the endpoint rather than from one attribute.
import { batteryTypeText, type Derivation, type ValueDefinition } from '../../../shared/profiles';
import { reachableValue } from './binary';
import { healthStateValue, valueQualityValue } from './health';
import { known, toInteger, unknown, type ValueNormalizer } from './values';

/** A node that cannot take a command now: its lock is offline, whatever it last reported. */
const OFFLINE: ReadonlySet<string> = new Set(['unreachable', 'stale', 'unknown']);
/** DoorLock DoorStateEnum DoorJammed. */
const DOOR_JAMMED = 2n;

/** What the lock can do now: offline, asleep (a sleepy device inside its silence window), jammed, or ok. */
const lockCondition: ValueNormalizer = (_raw, read, { health, activity }) => {
  if (!health) return unknown('not_reported');
  if (OFFLINE.has(health.state)) return known('offline');
  // The sidecar reports a jam (a LockJammed alarm or a DoorJammed door) as the node's fault, and a lock has no other.
  if (
    health.state === 'faulted' ||
    activity?.lockAlarm?.code === 'lockJammed' ||
    toInteger(read('doorState')) === DOOR_JAMMED
  ) {
    return known('jammed');
  }
  if (health.state === 'sleeping') return known('asleep');
  return known('ok');
};

const lockAlarm: ValueNormalizer = (_raw, _read, { activity }) =>
  activity?.lockAlarm
    ? { ...known(activity.lockAlarm.code), observedAt: activity.lockAlarm.at }
    : unknown('not_reported');

const lockLastChange: ValueNormalizer = (_raw, _read, { activity }) =>
  activity?.lockLastChange
    ? { ...known(activity.lockLastChange.source), observedAt: activity.lockLastChange.at }
    : unknown('not_reported');

const batteryLastReplaced: ValueNormalizer = (_raw, _read, { activity }) =>
  activity?.batteryReplacedAt
    ? { ...known(activity.batteryReplacedAt), observedAt: activity.batteryReplacedAt }
    : unknown('not_reported');

/** The battery's type and quantity as shown ("4 × AA"), from its description, designations and quantity. */
const batteryType: ValueNormalizer = (_raw, read) => {
  const type = batteryTypeText(read);
  return type === null ? unknown('not_reported') : known(type);
};

/** A feature bit of the endpoint's cluster as a yes/no value. */
const feature =
  (definition: ValueDefinition): ValueNormalizer =>
  (_raw, _read, { features }) => {
    if (!definition.feature || !features) return unknown('not_reported');
    return known(features(definition.feature.cluster).includes(definition.feature.name));
  };

const DERIVATIONS: Record<Exclude<Derivation, 'feature'>, ValueNormalizer> = {
  healthState: healthStateValue,
  valueQuality: valueQualityValue,
  reachable: reachableValue,
  lockCondition,
  lockAlarm,
  lockLastChange,
  batteryLastReplaced,
  batteryType,
};

export function derivedNormalizer(definition: ValueDefinition): ValueNormalizer | undefined {
  if (!definition.derive) return undefined;
  return definition.derive === 'feature' ? feature(definition) : DERIVATIONS[definition.derive];
}

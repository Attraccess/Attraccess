// A Matter node as Attraccess shows it: its names and kind, its parts and what needs attention.
import type { DeviceDescription, DeviceHealth, DeviceType } from '@attraccess/plugins-backend-sdk';
import type { PrimaryProfile } from '../../shared/profiles';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles, primaryProfile } from '../profiles/matching';
import { attentionOf } from './attention';
import { describeParts, type CommandSeconds } from './describe-parts';
import type { DeviceModel } from './device-model';
import { titleOf } from './node-facts';

const TYPES: Partial<Record<PrimaryProfile, DeviceType>> = {
  bridge_aggregator: 'bridge',
  lock: 'lock',
  onOff: 'plug',
  dimmable: 'light',
  colorLight: 'light',
  windowCovering: 'cover',
  valve: 'valve',
  fan: 'fan',
  electricalPower: 'meter',
  electricalEnergy: 'meter',
  generic: 'other',
  battery: 'other',
};

function endpointType(endpoint: DeviceModel['node']['endpoints'][number]): DeviceType {
  const input = matchInputOf(endpoint);
  const profile = primaryProfile(input);
  const variant = matchProfiles(input).find(({ definition }) => definition.key === profile)?.variant?.key;
  if (variant === 'light' || variant === 'plug') return variant;
  // Every other profile of the catalogue measures something.
  return TYPES[profile] ?? 'sensor';
}

/** What a device with several parts is: a bridge before all, else what it does before what it measures. */
function deviceType({ node }: DeviceModel): DeviceType {
  const types = node.endpoints.map(endpointType);
  const measures: readonly DeviceType[] = ['sensor', 'meter', 'other'];
  return (
    types.find((type) => type === 'bridge') ??
    types.find((type) => !measures.includes(type)) ??
    types.find((type) => type !== 'other') ??
    'other'
  );
}

/** Why, only when something is wrong: how a working device was found to work says nothing to anybody. */
export function healthOf({ health, healthState }: DeviceModel): DeviceHealth {
  const well = healthState === 'reachable' || healthState === 'sleeping';
  return {
    state: healthState,
    reason: well ? null : (health?.fault ?? health?.reason ?? null),
    since: health?.stateSince ?? null,
  };
}

export function describeDevice(model: DeviceModel, seconds: CommandSeconds): DeviceDescription {
  const { node, nodeId } = model;
  return {
    id: nodeId,
    name: titleOf(node),
    type: deviceType(model),
    model: [node.vendorName, node.productName].filter(Boolean).join(' ') || null,
    parts: describeParts(model, seconds),
    health: healthOf(model),
    removable: true,
    renamable: node.labelWritable,
    attention: attentionOf(model),
  };
}

// A Matter node as Attraccess shows it: its names and kind, its parts and what needs attention.
import type { DeviceDescription, DeviceHealth } from '@attraccess/plugins-backend-sdk';
import { attentionOf } from './attention';
import { describeParts, type CommandSeconds } from './describe-parts';
import type { DeviceModel } from './device-model';
import { titleOf } from './node-facts';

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
    parts: describeParts(model, seconds),
    health: healthOf(model),
    removable: true,
    renamable: node.labelWritable,
    attention: attentionOf(model),
  };
}

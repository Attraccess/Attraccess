// Who is in an inventory, by the ID Attraccess has for it, and what of it changed.
import { isDeepStrictEqual } from 'node:util';
import type { Z2mDevice, Z2mGroup } from '../z2m/messages';
import type { Inventory } from './model';

type InventoryEntry = { device: Z2mDevice; group?: undefined } | { group: Z2mGroup; device?: undefined };

interface Index {
  byId: Map<string, InventoryEntry>;
  names: Set<string>;
}

/** A group is named by the coordinator it lives on, so that it stays the same when the connection is set up again. */
export const groupDeviceId = (inventory: Inventory, group: Z2mGroup): string | null =>
  inventory.info?.coordinatorIeee ? `group-${inventory.info.coordinatorIeee}-${group.id}` : null;

/** An inventory is replaced as a whole, never changed: its index is built once. */
const indexes = new WeakMap<Inventory, Index>();

function indexOf(inventory: Inventory): Index {
  const known = indexes.get(inventory);
  if (known) return known;
  const index: Index = { byId: new Map(), names: new Set() };
  const add = (id: string | null, name: string, entry: InventoryEntry) => {
    index.names.add(name);
    if (id && !index.byId.has(id)) index.byId.set(id, entry);
  };
  for (const device of inventory.devices) add(device.ieee, device.name, { device });
  for (const group of inventory.groups) add(groupDeviceId(inventory, group), group.name, { group });
  indexes.set(inventory, index);
  return index;
}

export const entryOf = (inventory: Inventory | null, deviceId: string): InventoryEntry | undefined =>
  inventory ? indexOf(inventory).byId.get(deviceId) : undefined;

export const listsName = (inventory: Inventory | null, name: string): boolean =>
  inventory !== null && indexOf(inventory).names.has(name);

/** The new list with every entry that did not change as the object it was: what is known about that one stays true. */
function merged<T>(before: T[], now: T[] | undefined, key: (entry: T) => unknown): T[] {
  if (!now) return before;
  const known = new Map(before.map((entry) => [key(entry), entry]));
  const next = now.map((entry) => {
    const old = known.get(key(entry));
    return old !== undefined && isDeepStrictEqual(old, entry) ? old : entry;
  });
  return next.length === before.length && next.every((entry, index) => entry === before[index]) ? before : next;
}

/** The inventory with what was heard; the same object when that is nothing new. */
export function mergeInventory(before: Inventory | null, heard: Partial<Inventory>): Inventory {
  const old: Inventory = before ?? { info: null, devices: [], groups: [] };
  const next: Inventory = {
    info: heard.info === undefined || isDeepStrictEqual(heard.info, old.info) ? old.info : heard.info,
    devices: merged(old.devices, heard.devices, (device) => device.ieee),
    groups: merged(old.groups, heard.groups, (group) => group.id),
  };
  const unchanged = next.info === old.info && next.devices === old.devices && next.groups === old.groups;
  return before && unchanged ? before : next;
}

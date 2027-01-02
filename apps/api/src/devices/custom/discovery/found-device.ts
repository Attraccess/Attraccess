// Puts what belongs to one announced device together into one definition.
import {
  MqttDeviceDefinitionSchema,
  type MqttDeviceDefinition,
  type MqttDevicePicture,
} from '@attraccess/application-models';
import { cutText } from '../cut-text';
import type { AnnouncedEntity } from './announcement';
import { availabilityOf, type AvailabilityResult } from './availability';
import { converted } from './entities';
import { UnsupportedError, type UnsupportedReason } from './unsupported';
import type { Language } from './words';

export interface UnsupportedEntity {
  name: string;
  component: string;
  reason: UnsupportedReason;
}

export interface FoundDevice {
  /** Everything it can be recognised by; the first one is stored. */
  ids: string[];
  name: string;
  /** The logo of the project it is recognised by; null when it is not recognised. */
  picture: MqttDevicePicture | null;
  /** Null when nothing of it is supported. */
  definition: MqttDeviceDefinition | null;
  unsupported: UnsupportedEntity[];
  availability: AvailabilityResult['support'];
}

export interface Group {
  ids: Set<string>;
  entities: AnnouncedEntity[];
}

const texts = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((it): it is string => typeof it === 'string' && it !== '');

function idsOf({ device, id }: AnnouncedEntity): string[] {
  const connections = Array.isArray(device?.connections) ? device.connections : [];
  const ids = [
    ...texts(device?.identifiers),
    ...connections.filter(Array.isArray).map((connection) => connection.map(String).join(':')),
  ];
  return (ids.length > 0 ? ids : [`entity:${id}`]).map((it) => cutText(it, 500));
}

/** Entities belong to one device when any of its identifiers is the same. */
export function grouped(entities: readonly AnnouncedEntity[]): Group[] {
  // Looked up by identifier: a broker can keep thousands of announcements.
  const groupOf = new Map<string, Group>();
  const position = new Map<Group, number>();
  const join = (group: Group, ids: Iterable<string>) => {
    for (const id of ids) {
      group.ids.add(id);
      groupOf.set(id, group);
    }
  };
  for (const [index, entity] of entities.entries()) {
    const ids = idsOf(entity);
    const same = [...new Set(ids.flatMap((id) => groupOf.get(id) ?? []))].sort(
      (a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0),
    );
    const target = same[0] ?? { ids: new Set<string>(), entities: [] };
    if (same.length === 0) position.set(target, index);
    for (const other of same.slice(1)) {
      join(target, other.ids);
      target.entities.push(...other.entities);
      position.delete(other);
    }
    join(target, ids);
    target.entities.push(entity);
  }
  return [...position.keys()];
}

/** A key a saved flow can refer to. */
function keyFor(entity: AnnouncedEntity, used: Set<string>): string {
  const plain = entity.objectId.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 50);
  const start = /^[a-zA-Z]/.test(plain) ? plain : `${entity.component}_${plain}`;
  let key = start;
  for (let number = 2; used.has(key); number += 1) key = `${start}_${number}`;
  used.add(key);
  return key;
}

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/** The name of an entity; null when it only goes by the name of its device. */
const entityName = ({ config, device }: AnnouncedEntity): string | null =>
  device === null ? null : textOf(config.name);

export function foundDevice(
  { ids, entities: announced }: Group,
  serverId: number,
  language: Language,
  picture: MqttDevicePicture | null = null,
): FoundDevice {
  const entities = [...announced].sort((a, b) => a.id.localeCompare(b.id));
  const device = entities.find((entity) => entity.device !== null)?.device ?? null;
  const name = cutText(textOf(device?.name) ?? textOf(entities[0].config.name) ?? entities[0].objectId, 200);
  const used = new Set<string>();
  const unsupported: UnsupportedEntity[] = [];
  const taken: AnnouncedEntity[] = [];
  const [states, actions]: [unknown[], unknown[]] = [[], []];
  for (const entity of entities) {
    const own = entityName(entity);
    const tell = (reason: UnsupportedReason) =>
      unsupported.push({ name: own ?? name, component: entity.component, reason });
    try {
      const { states: more, actions: does, left } = converted(entity, keyFor(entity, used), own, language);
      states.push(...more);
      actions.push(...does);
      taken.push(entity);
      left.forEach(tell);
    } catch (error) {
      if (!(error instanceof UnsupportedError)) throw error;
      tell(error.reason);
    }
  }
  const { availability, support } = availabilityOf(taken.map(({ config }) => config));
  const [discoveryId] = ids;
  const found = { ids: [...ids], name, unsupported, availability: support, picture };
  if (taken.length === 0) return { ...found, definition: null };
  const definition = MqttDeviceDefinitionSchema.safeParse({
    discoveryId,
    serverId,
    availability,
    states,
    actions,
    ...(picture && { picture }),
  });
  if (definition.success) return { ...found, definition: definition.data };
  // Something in it is out of all proportion, such as a topic without an end.
  const all = taken.map((entity): UnsupportedEntity => {
    return { name: entityName(entity) ?? name, component: entity.component, reason: 'incomplete' };
  });
  return { ...found, definition: null, unsupported: [...unsupported, ...all] };
}

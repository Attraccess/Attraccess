// What a device offers the state and event nodes: its parts, and the values of each, from the profiles its endpoints
// match. A value is named `<profileKey>.<valueKey>`, a part by its endpoint number; nothing else refers to them.
import {
  CLUSTER,
  isProfileKey,
  localized,
  NODE_LEVEL_GROUPS,
  profileDefinition,
  type ProfileDefinition,
  type ValueDefinition,
} from '../../shared/profiles';
import type { SidecarEndpoint, SidecarNode } from '../devices/live.service';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles, serverClusters } from '../profiles/matching';
import { titled, type Text } from './common-fields';

/** Which node asks: they do not all offer the same values. */
export type ValuePurpose = 'changed' | 'read' | 'wait';

export type ValueRef = { profile: ProfileDefinition; value: ValueDefinition };
export type OfferedValue = ValueRef & { ref: string; clusterId: number | null; attributeId: number | null };
export type Part = { endpointId: number; name: Text; values: OfferedValue[]; own: boolean };

export const valueRef = ({ profile, value }: ValueRef): string => `${profile.key}.${value.key}`;

/** The profile value a saved `value` names, or null when it has the wrong shape or names none. */
export function parseValueRef(ref: unknown): ValueRef | null {
  const [profileKey, valueKey] = typeof ref === 'string' ? ref.split('.') : [];
  if (!profileKey || !isProfileKey(profileKey)) return null;
  const profile = profileDefinition(profileKey);
  const value = profile.values.find((candidate) => candidate.key === valueKey && candidate.role !== 'constraint');
  return value ? { profile, value } : null;
}

/** Computed by the plugin (health, a lock's condition or last change) rather than read from one attribute. */
export const isComputed = (value: ValueDefinition): boolean => value.derive !== undefined;

const isNodeLevel = (profile: ProfileDefinition) => NODE_LEVEL_GROUPS.includes(profile.group);

/** A text or a date has nothing to wait for; health is only read (its own node starts flows). */
function offeredFor(purpose: ValuePurpose, { profile, value }: ValueRef): boolean {
  if (profile.key === 'health') return purpose === 'read';
  return purpose !== 'wait' || (value.type !== 'string' && value.type !== 'datetime');
}

/** The values one endpoint offers a node, in catalogue order. */
export function valuesOf(endpoint: SidecarEndpoint, purpose: ValuePurpose): OfferedValue[] {
  const values = matchProfiles(matchInputOf(endpoint)).flatMap((match) =>
    match.values
      .filter(({ definition, listed }) => definition.role !== 'constraint' && (listed || isComputed(definition)))
      .map(({ definition, clusterId, attributeId }) => ({
        profile: match.definition,
        value: definition,
        ref: valueRef({ profile: match.definition, value: definition }),
        clusterId,
        attributeId,
      }))
      .filter((offered) => offeredFor(purpose, offered)),
  );
  // Every endpoint matches the health profile: alone, it would list parts that offer nothing of their own.
  return endpoint.endpointId === 0 || values.some(({ profile }) => profile.key !== 'health') ? values : [];
}

const PART: Text = { en: 'Part', de: 'Teil' };
const WHOLE_DEVICE: Text = { en: 'Whole device', de: 'Gesamtes Gerät' };

/** A part's name: its own label, else what it is, with its endpoint number. */
export function partName(endpoint: SidecarEndpoint, kindKey: string | null): Text {
  const kind = kindKey ? localized(kindKey) : null;
  const fallback = endpoint.endpointId === 0 ? WHOLE_DEVICE : PART;
  const text = kind ? { en: kind.title, de: kind.translations.de.title } : fallback;
  const name = (lang: 'en' | 'de') => `${endpoint.label || text[lang]} (${endpoint.endpointId})`;
  return { en: name('en'), de: name('de') };
}

/** The parts of a device that offer something for the node. */
export function partsOf(node: SidecarNode, purpose: ValuePurpose): Part[] {
  return node.endpoints.flatMap((endpoint) => {
    const values = valuesOf(endpoint, purpose);
    if (values.length === 0) return [];
    const main = values.find(({ profile }) => !isNodeLevel(profile));
    const name = partName(endpoint, main?.profile.labelKey ?? null);
    return [{ endpointId: endpoint.endpointId, name, values, own: main !== undefined }];
  });
}

const sendsLockEvents = (endpoint: SidecarEndpoint) => serverClusters(matchInputOf(endpoint).clusters).has('doorLock');
export const DOOR_LOCK_CLUSTER = CLUSTER.doorLock;

/** The parts of a device that send events a flow can start from: door locks. */
export const eventPartsOf = (node: SidecarNode): Part[] =>
  node.endpoints.filter(sendsLockEvents).map((endpoint) => ({
    endpointId: endpoint.endpointId,
    name: partName(endpoint, 'profiles.doorLock.label'),
    values: [],
    own: true,
  }));

/**
 * The part to preselect: the only one, or the only one with values of its own. Every device's root endpoint offers its
 * reachability, so a plug with one socket has two parts and still one obvious choice.
 */
export function defaultPart(parts: readonly Part[]): Part | null {
  const own = parts.filter((part) => part.own);
  if (own.length === 1) return own[0];
  return parts.length === 1 ? parts[0] : null;
}

export const partProperty = (
  parts: readonly Part[],
  texts: { description: Text; none: Text },
): Record<string, unknown> => {
  const fallback = defaultPart(parts);
  const description = parts.length === 0 ? texts.none : texts.description;
  return {
    type: 'integer',
    title: PART.en,
    description: description.en,
    translations: { de: { title: PART.de, description: description.de } },
    oneOf: parts.map((part) => ({ const: part.endpointId, ...titled(part.name) })),
    ...(fallback ? { default: fallback.endpointId } : {}),
    refreshesSchema: true,
  };
};

export const endpointIdOf = (config: { endpointId?: unknown }): number | null =>
  typeof config.endpointId === 'number' && Number.isInteger(config.endpointId) && config.endpointId >= 0
    ? config.endpointId
    : null;

export const nodeIdOf = (config: { nodeId?: unknown }): string | null =>
  typeof config.nodeId === 'string' && config.nodeId !== '' ? config.nodeId : null;

export const PART_GONE = 'This part of the device no longer exists.';
export const VALUE_GONE = 'This part of the device no longer offers this value.';

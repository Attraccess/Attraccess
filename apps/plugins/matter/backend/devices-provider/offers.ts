// What an endpoint offers: the values of the profiles it matches. A value is named `<profileKey>.<valueKey>`, a part by
// its endpoint number; saved flow nodes refer to both.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { localized, NODE_LEVEL_GROUPS, type ProfileDefinition, type ValueDefinition } from '../../shared/profiles';
import type { SidecarEndpoint } from '../devices/live.service';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';

export type OfferedValue = {
  ref: string;
  profile: ProfileDefinition;
  value: ValueDefinition;
  clusterId: number | null;
  attributeId: number | null;
};

/** Computed by the plugin (health, a lock's condition or last change) rather than read from one attribute. */
export const isComputed = (value: ValueDefinition): boolean => value.derive !== undefined;

const isNodeLevel = (profile: ProfileDefinition) => NODE_LEVEL_GROUPS.includes(profile.group);

/** The values one endpoint offers, in catalogue order. */
export function valuesOf(endpoint: SidecarEndpoint): OfferedValue[] {
  const values = matchProfiles(matchInputOf(endpoint)).flatMap((match) =>
    match.values
      .filter(({ definition, listed }) => definition.role !== 'constraint' && (listed || isComputed(definition)))
      .map(({ definition, clusterId, attributeId }) => ({
        ref: `${match.definition.key}.${definition.key}`,
        profile: match.definition,
        value: definition,
        clusterId,
        attributeId,
      })),
  );
  // Every endpoint matches the health profile: alone, it would list parts that offer nothing of their own.
  return endpoint.endpointId === 0 || values.some(({ profile }) => profile.key !== 'health') ? values : [];
}

/** The profile that says what the endpoint does, or undefined when it only speaks for the device as a whole. */
export const ownProfile = (values: readonly OfferedValue[]): ProfileDefinition | undefined =>
  values.find(({ profile }) => !isNodeLevel(profile))?.profile;

const PART: DeviceText = { en: 'Part', de: 'Teil' };
const WHOLE_DEVICE: DeviceText = { en: 'Whole device', de: 'Gesamtes Gerät' };

/** A part's name: its own label, else what it is, with its endpoint number. */
export function partName(endpoint: SidecarEndpoint, kind: ProfileDefinition | undefined): DeviceText {
  const fallback = endpoint.endpointId === 0 ? WHOLE_DEVICE : PART;
  const text = kind ? localized(kind.labelKey) : fallback;
  const name = (lang: 'en' | 'de') => `${endpoint.label || text[lang]} (${endpoint.endpointId})`;
  return { en: name('en'), de: name('de') };
}

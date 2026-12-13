// What an administrator should look at: every value that is an alarm now (smoke, a jammed lock), and a battery that asks
// for attention. The other values the device page highlights (a lock asleep, a door ajar) are no problem to solve.
import type { DeviceAttention, DeviceText } from '@attraccess/plugins-backend-sdk';
import {
  isProfileKey,
  profileDefinition,
  type CapabilityState,
  type CapabilityValueState,
  type ProfileKey,
} from '../../shared/profiles';
import type { DeviceModel } from './device-model';
import { pageOf } from './node-facts';
import { ownProfile, partName, valuesOf, type OfferedValue } from './offers';
import { choiceText, ofProfile } from './value-text';

function textOf(profileKey: ProfileKey, { key, value }: CapabilityValueState, part: DeviceText | null) {
  const profile = profileDefinition(profileKey);
  const definition = profile.values.find((candidate) => candidate.key === key);
  if (!definition || value === null) return null;
  const [title, choice] = [ofProfile(profile, definition.labelKey), choiceText(profile, definition, String(value))];
  const text = (lang: 'en' | 'de') => `${part ? `${part[lang]}: ` : ''}${title[lang]}: ${choice[lang]}`;
  return { en: text('en'), de: text('de') };
}

/** The last alarm of a lock is history: what is wrong now is its condition. */
const needsAttention = (capability: CapabilityState, value: CapabilityValueState): boolean =>
  capability.key === 'battery' ? value.alarm || value.attention : value.alarm && value.key !== 'lastAlarm';

/** As on the device page: an alarm, and a critical battery. */
const severityOf = ({ alarm, value }: CapabilityValueState): DeviceAttention['severity'] =>
  alarm || value === 'critical' ? 'danger' : 'warning';

/** Only these parts can have a notice: the others are not worked out with every report. */
const canNeedAttention = (values: readonly OfferedValue[]): boolean =>
  values.some(({ profile, value }) => profile.key === 'battery' || (value.alarm?.length ?? 0) > 0);

export function attentionOf(model: DeviceModel): DeviceAttention[] {
  const parts = model.node.endpoints
    .map((endpoint) => ({ endpoint, values: valuesOf(endpoint) }))
    .filter(({ values }) => ownProfile(values) !== undefined);
  return parts.flatMap(({ endpoint, values }) => {
    if (!canNeedAttention(values)) return [];
    const name = parts.length > 1 ? partName(endpoint, ownProfile(values)) : null;
    return model.capabilities(endpoint.endpointId).flatMap((capability) =>
      capability.values.flatMap((value): DeviceAttention[] => {
        if (!needsAttention(capability, value) || !isProfileKey(capability.key)) return [];
        const text = textOf(capability.key, value, name);
        if (!text) return [];
        const key = `${endpoint.endpointId}.${capability.key}.${value.key}`;
        return [{ key, severity: severityOf(value), text, link: pageOf(model.nodeId) }];
      }),
    );
  });
}

// The texts of a profile's values and of what they can be, in both languages, for the flow node schemas. The device
// page words them the same way.
import { localized, profileLabel } from './labels';
import type { ProfileDefinition, Unit, ValueDefinition } from './types';
import { UNIT_SYMBOL } from './units';

export type LocalizedText = { title: string; translations: { de: { title: string } } };

const firstKey = (keys: readonly string[]) => keys.find((key) => profileLabel(key) !== undefined) ?? keys[0];

/** `Profile: Value`, with the unit it is shown in. */
export function valueTitle(profile: ProfileDefinition, value: ValueDefinition, unit: Unit | null): LocalizedText {
  const [profileText, valueText] = [localized(profile.labelKey), localized(value.labelKey)];
  const suffix = unit ? ` (${UNIT_SYMBOL[unit]})` : '';
  return {
    title: `${profileText.title}: ${valueText.title}${suffix}`,
    translations: {
      de: { title: `${profileText.translations.de.title}: ${valueText.translations.de.title}${suffix}` },
    },
  };
}

/** One possible value of a boolean or enum value, in words. A profile may name a shared enum value its own way. */
export function choiceText(profile: ProfileDefinition, value: ValueDefinition, choice: string): LocalizedText {
  return localized(
    firstKey(
      value.type === 'boolean'
        ? [
            `profiles.booleans.${profile.key}.${value.key}.${choice}`,
            `profiles.booleans.${choice === 'true' ? 'yes' : 'no'}`,
          ]
        : [`profiles.${profile.key}.enum.${choice}`, `profiles.enum.${choice}`],
    ),
  );
}

/** What a boolean or enum value can be, as config strings with their texts; empty for any other type. */
export function choicesOf(profile: ProfileDefinition, value: ValueDefinition): ({ const: string } & LocalizedText)[] {
  const choices =
    value.type === 'boolean' ? ['true', 'false'] : value.type === 'enum' ? (value.constraints?.enum ?? []) : [];
  return choices.filter(Boolean).map((choice) => ({ const: choice, ...choiceText(profile, value, choice) }));
}

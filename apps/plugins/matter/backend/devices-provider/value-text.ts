// The texts of a profile's values and of what they can be. The device page words them the same way.
import type { DeviceOption, DeviceText } from '@attraccess/plugins-backend-sdk';
import { localized, profileLabel, type ProfileDefinition, type ValueDefinition } from '../../shared/profiles';

/** `Profile: Value` or `Profile: Command`. */
export function ofProfile(profile: ProfileDefinition, labelKey: string): DeviceText {
  const [first, second] = [localized(profile.labelKey), localized(labelKey)];
  return { en: `${first.en}: ${second.en}`, de: `${first.de}: ${second.de}` };
}

/** One possible value of a boolean or enum value, in words. A profile may name a shared enum value its own way. */
export function choiceText(profile: ProfileDefinition, value: ValueDefinition, choice: string): DeviceText {
  const [own, shared] =
    value.type === 'boolean'
      ? [
          `profiles.booleans.${profile.key}.${value.key}.${choice}`,
          `profiles.booleans.${choice === 'true' ? 'yes' : 'no'}`,
        ]
      : [`profiles.${profile.key}.enum.${choice}`, `profiles.enum.${choice}`];
  return localized(profileLabel(own) === undefined ? shared : own);
}

/** What a boolean or enum value can be; undefined for any other type. */
export function choicesOf(profile: ProfileDefinition, value: ValueDefinition): DeviceOption[] | undefined {
  const choices = value.type === 'boolean' ? ['true', 'false'] : value.type === 'enum' ? value.constraints?.enum : null;
  return choices?.filter(Boolean).map((choice) => ({ value: choice, name: choiceText(profile, value, choice) }));
}

import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { MatchedProfileView } from '../../../shared/profiles';

/**
 * The text that names a matched capability (standard profile): its label, then ` · ` and its variant when the device
 * type names one ("Switch (On/Off) · Plug"). Shared by the device page and the commissioning naming step, so both say
 * the same.
 */
export const capabilityLabel = (
  t: TFunction,
  profile: Pick<MatchedProfileView, 'labelKey' | 'variantLabelKey'>,
): string => (profile.variantLabelKey ? `${t(profile.labelKey)} · ${t(profile.variantLabelKey)}` : t(profile.labelKey));

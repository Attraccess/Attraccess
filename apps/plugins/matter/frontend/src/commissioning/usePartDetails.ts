import { NODE_LEVEL_GROUPS, type MatchedProfileView } from '../../../shared/profiles';
import { capabilityLabel } from '../devices/capabilityLabel';
import { profileKey, showsProfileChip, type EndpointTypeInput } from '../devices/endpointType';
import { useMatterTranslations } from '../i18n';

/** What the naming step shows of a part next to its name field: its profile chip and its capability labels. */
export interface PartDetailsText {
  /** The primary profile, only where it adds to the type label (the device page's rule). */
  chip: string | null;
  /** Each matched capability: its profile key and the device page's label for it. */
  capabilities: { key: string; label: string }[];
}

/**
 * The words that tell the parts of a new device apart in the naming step, as the device page says them: the profile
 * chip and every matched capability in catalogue order. Reachability and health describe the device, not the part, so
 * they are left out. `null` when there is neither, so the field shows nothing extra. Used by FinishStep.
 */
export function usePartDetails() {
  const { t } = useMatterTranslations();
  return (part: EndpointTypeInput & { profiles: readonly MatchedProfileView[] }): PartDetailsText | null => {
    const chip = showsProfileChip(part) && part.profile ? t(profileKey(part.profile)) : null;
    const capabilities = part.profiles
      .filter((profile) => !NODE_LEVEL_GROUPS.includes(profile.group))
      .map((profile) => ({ key: profile.key, label: capabilityLabel(t, profile) }));
    return chip === null && capabilities.length === 0 ? null : { chip, capabilities };
  };
}

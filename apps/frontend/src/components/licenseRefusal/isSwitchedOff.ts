import { LicenseRefusalCode } from '@attraccess/application-models';
import type { LicenseRefusal } from '../../utils/apiError';

/** Whether the module is refused because an administrator switched it off (see `SwitchedOffModule`). */
export function isSwitchedOff(refusal: LicenseRefusal | null): boolean {
  return refusal?.code === LicenseRefusalCode.ModuleDisabled;
}

import type { LicenseRefusal } from '../../utils/apiError';
import { useLicenseRefusalMessage } from './useLicenseRefusalMessage';

/** The title of the toast for a license refusal (rendered inside the toast, so it follows the language). */
export function LicenseRefusalToastTitle({ refusal }: Readonly<{ refusal: LicenseRefusal }>) {
  return useLicenseRefusalMessage(refusal).title;
}

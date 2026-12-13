import type { ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';

/** The server stores `unknown:<id>` for a device whose address was taken over by another one. */
const UNKNOWN_ADDRESS = 'unknown:';

export function useAddressLabel(): (device: Pick<ShellyDevice, 'ipAddress'>) => string {
  const { t } = useShellyTranslations();
  return ({ ipAddress }) => (ipAddress.startsWith(UNKNOWN_ADDRESS) ? t('devices.addressUnknown') : ipAddress);
}

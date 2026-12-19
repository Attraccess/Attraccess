import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { CC100_SUPPORTED_FIRMWARE } from '../../../../backend/host/firmware-identity';

/**
 * A session's firmware baseline as shown to the operator. The server's baseline 31 accepts both WAGO releases it
 * commissions, so the value names them rather than suggest the controller runs firmware 31.
 */
export function firmwareBaselineValue(baseline: string, t: TFunction): string {
  return baseline === '31'
    ? t('commissioningUI.firmwareBaselineValue', { baseline, firmware: CC100_SUPPORTED_FIRMWARE.join(' / ') })
    : baseline;
}

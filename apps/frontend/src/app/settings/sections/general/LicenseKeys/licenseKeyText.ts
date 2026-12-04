import { TExists, TFunction } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import { getApiErrorCode, getApiErrorMessage } from '../../../../../utils/apiError';

/** The translated reason a key is invalid; the server's text for one without a translation. */
export function licenseReasonText(t: TFunction, tExists: TExists, reason: string | undefined): string {
  if (!reason) return '';
  return tExists(`reason.${reason}`) ? t(`reason.${reason}`) : reason;
}

/** Why adding a license key failed. */
export function addLicenseKeyErrorText(t: TFunction, tExists: TExists, error: Error): string {
  const code = getApiErrorCode(error);
  if (code === 'LICENSE_KEY_INVALID') {
    const { reason } = (error as ApiError).body as { reason?: string };
    return t('errors.invalid', { reason: licenseReasonText(t, tExists, reason) });
  }
  if (code === 'LICENSE_KEY_DUPLICATE') return t('errors.duplicate');
  if (code === 'LICENSE_KEY_LIMIT_REACHED') return t('errors.limit');
  return getApiErrorMessage(error);
}

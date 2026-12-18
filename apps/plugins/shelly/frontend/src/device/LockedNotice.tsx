import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useShellyTranslations } from '../i18n';

/** A protected device without a usable stored admin password: every device call needs it first. */
export function LockedNotice() {
  const { t } = useShellyTranslations();
  return (
    <StatusAlert status="warning" title={t('device.locked.title')} data-cy="shelly-device-locked">
      {t('device.locked.message')}
    </StatusAlert>
  );
}

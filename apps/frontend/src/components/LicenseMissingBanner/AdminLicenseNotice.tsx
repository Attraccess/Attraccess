import { AlertDescription, Button } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetLicenseServerStatus, useGetSystemSettings } from '@attraccess/react-query-client';
import { useNavigate } from 'react-router-dom';
import { CopyInstanceIdButton } from '../licenseRequest/CopyInstanceIdButton';
import { LicenseRequestMailLink } from '../licenseRequest/LicenseRequestMailLink';
import { LICENSE_SETTINGS_PATH } from '../licenseRefusal/useLicenseRefusalMessage';
import en from './en.json';
import de from './de.json';

/** How often to look for the Instance ID while the instance is not registered yet. */
const INSTANCE_ID_POLL_MS = 30_000;

/** The part of the banner for people with `system.settings.manage`: what is blocked and how to get a license. */
export function AdminLicenseNotice() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { data: licenseServer } = useGetLicenseServerStatus({}, undefined, {
    // Also while there is no answer yet: the API may be restarting.
    refetchInterval: ({ state: { data } }) =>
      !data || (data.enabled && !data.instanceId) ? INSTANCE_ID_POLL_MS : false,
  });
  const { data: settings } = useGetSystemSettings();
  // Switched off after a registration: the ID is still known, but no license can arrive for it.
  const instanceId = licenseServer?.enabled ? licenseServer.instanceId : null;

  return (
    <>
      <AlertDescription>
        {t('blocked')}{' '}
        {/* On a phone the banner sits above every page: there the Instance ID is only in the email and to copy. */}
        {instanceId && <span className="max-sm:hidden">{t('admin.withInstanceId', { instanceId })}</span>}
        <span className={instanceId ? 'sm:hidden' : undefined}>{t('admin.withoutInstanceId')}</span>
      </AlertDescription>
      <div className="mt-1 flex flex-wrap gap-2">
        <LicenseRequestMailLink size="sm" instanceId={instanceId} url={settings?.app.url} />
        {instanceId && <CopyInstanceIdButton instanceId={instanceId} showFullLabel />}
        <Button
          size="sm"
          variant="secondary"
          onPress={() => navigate(LICENSE_SETTINGS_PATH)}
          data-cy="license-missing-open-settings"
        >
          {t('admin.openSettings')}
        </Button>
      </div>
    </>
  );
}

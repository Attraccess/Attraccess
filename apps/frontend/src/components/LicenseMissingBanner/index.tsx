import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetLicenseInformation } from '@attraccess/react-query-client';
import { useAuth } from '../../hooks/useAuth';
import { AdminLicenseNotice } from './AdminLicenseNotice';
import en from './en.json';
import de from './de.json';

/** How often an open page looks for a license while there is none. */
const LICENSE_MISSING_POLL_MS = 30_000;
/** How often it notices that the license ended while the page stays open. */
const LICENSE_VALID_POLL_MS = 5 * 60_000;

/**
 * Tells everyone who is signed in, on every page, that there is no valid license, and administrators how to get one.
 * It goes by itself once a license is there: it cannot be dismissed. Nothing shows until the license has been read.
 */
export function LicenseMissingBanner() {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const { data: license } = useGetLicenseInformation({}, undefined, {
    refetchInterval: (query) => (query.state.data?.valid ? LICENSE_VALID_POLL_MS : LICENSE_MISSING_POLL_MS),
    refetchOnWindowFocus: true,
  });

  if (!license || license.valid) return null;
  const state = license.reason === 'LICENSE_KEY_NOT_CONFIGURED' ? 'notConfigured' : 'notValid';

  return (
    <Alert
      status="warning"
      role="status"
      className="rounded-none border-b border-warning/40 bg-warning-soft shadow-none"
      data-cy="license-missing-banner"
      data-state={state}
    >
      <AlertStatusIcon status="warning" />
      <AlertContent>
        <AlertTitle>{t(`title.${state}`)}</AlertTitle>
        {hasPermission('system.settings.manage') ? (
          <AdminLicenseNotice />
        ) : (
          <AlertDescription>{t(`other.${state}`)}</AlertDescription>
        )}
      </AlertContent>
    </Alert>
  );
}

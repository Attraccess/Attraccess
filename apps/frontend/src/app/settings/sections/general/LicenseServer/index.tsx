import { useEffect, useRef } from 'react';
import { Chip, Link, Spinner } from '@heroui/react';
import { RotateCwIcon } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, StatusAlert, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  LicenseServerStatusDto,
  UseGetLicenseServerStatusKeyFn,
  useGetLicenseServerStatus,
  useSyncLicenseServer,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../../utils/apiError';
import { SettingsRow } from '../../../components/SettingsRow';
import { useRefreshLicenseQueries } from '../LicenseKeys/useRefreshLicenseQueries';
import en from './en.json';
import de from './de.json';

const CONNECTION_COLORS: Record<LicenseServerStatusDto['connection'], 'success' | 'danger' | 'default'> = {
  disabled: 'default',
  registering: 'default',
  'connected-live': 'success',
  idle: 'success',
  unreachable: 'danger',
};

/** Whether a sync left the instance connected without an error. */
const isHealthy = (status: LicenseServerStatusDto) =>
  (status.connection === 'connected-live' || status.connection === 'idle') && !status.lastError;

/**
 * The connection to the license server: state, last sync, instance ID, "Sync now" and the telemetry note. Settings →
 * General, which only users with `system.settings.manage` open, is its only place.
 */
export function LicenseServer() {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const refreshLicenses = useRefreshLicenseQueries();
  const formatDate = useDateTimeFormatter({ showTime: true });
  /** The translated reason of the last error; the API's English detail is only shown next to it. */
  const errorText = (next: LicenseServerStatusDto) =>
    next.lastErrorCode && next.lastErrorCode in en.errorCode
      ? t(`errorCode.${next.lastErrorCode}`)
      : (next.lastError ?? undefined);
  const {
    data: status,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useGetLicenseServerStatus(undefined, undefined, { refetchInterval: 30_000 });
  const { mutate: syncNow, isPending } = useSyncLicenseServer(undefined, {
    onSuccess(next) {
      queryClient.setQueryData(UseGetLicenseServerStatusKeyFn(), next);
      if (isHealthy(next)) {
        toast.success({ title: t('sync.success') });
      } else {
        toast.warning({
          title: t('sync.notConnected'),
          description: errorText(next) ?? t(`connection.${next.connection}`),
        });
      }
    },
    onError(error) {
      toast.error({ title: t('sync.failed'), description: getApiErrorMessage(error as ApiError) });
    },
  });

  // A new key list (pushed by the server, found by the hourly check or by "Sync now") changes the stored keys.
  const keyListVersion = status?.keyListVersion;
  const seenKeyListVersion = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (keyListVersion === undefined) return;
    if (seenKeyListVersion.current !== undefined && seenKeyListVersion.current !== keyListVersion) {
      void refreshLicenses();
    }
    seenKeyListVersion.current = keyListVersion;
  }, [keyListVersion, refreshLicenses]);

  return (
    <SettingsRow stacked label={t('label')} hint={t('hint')} data-testid="license-server-card">
      <div className="flex w-full min-w-0 flex-col gap-3">
        {isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Spinner size="sm" />
            {t('loading')}
          </div>
        )}
        {isError && !status && (
          <div className="flex flex-col items-start gap-2">
            <StatusAlert status="danger" title={t('loadFailed')} />
            <Button size="sm" variant="secondary" isPending={isFetching} onPress={() => void refetch()}>
              <RotateCwIcon className="size-4" />
              {t('retry')}
            </Button>
          </div>
        )}
        {status && !status.enabled && <StatusAlert status="default">{t('disabled')}</StatusAlert>}
        {status?.enabled && (
          <>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">{t('connection.label')}</dt>
              <dd>
                <Chip size="sm" variant="soft" color={CONNECTION_COLORS[status.connection]}>
                  {t(`connection.${status.connection}`)}
                </Chip>
              </dd>
              <dt className="text-muted">{t('lastSync')}</dt>
              <dd data-testid="license-server-last-sync">
                {status.lastSyncAt ? formatDate(status.lastSyncAt) : t('never')}
              </dd>
              <dt className="text-muted">{t('instanceId')}</dt>
              <dd className="break-all font-mono text-xs">{status.instanceId ?? t('noInstanceId')}</dd>
              <dt className="text-muted">{t('keyListVersion')}</dt>
              <dd data-testid="license-server-key-list-version">{status.keyListVersion}</dd>
            </dl>
            {status.connection === 'unreachable' && <p className="text-xs text-muted">{t('unreachableHint')}</p>}
            {status.lastError && (
              <StatusAlert
                status="warning"
                title={status.lastErrorAt ? t('lastErrorAt', { date: formatDate(status.lastErrorAt) }) : t('lastError')}
              >
                {errorText(status)}
                {status.lastErrorCode && status.lastErrorCode in en.errorCode && (
                  <span className="mt-1 block break-all font-mono text-xs text-muted">{status.lastError}</span>
                )}
              </StatusAlert>
            )}
            <div>
              <Button variant="secondary" isPending={isPending} onPress={() => syncNow(undefined)}>
                {t('sync.button')}
              </Button>
            </div>
            <p className="text-xs text-muted" data-testid="license-server-telemetry-note">
              {t(status.telemetryEnabled ? 'telemetry.on' : 'telemetry.off')}{' '}
              <Link href={t('telemetry.docsUrl')} target="_blank" rel="noreferrer" className="text-xs">
                {t('telemetry.docs')}
                <Link.Icon />
              </Link>
            </p>
          </>
        )}
      </div>
    </SettingsRow>
  );
}

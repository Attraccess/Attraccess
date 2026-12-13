import { Chip } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, StatusAlert, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  UseGetLicenseServerStatusKeyFn,
  useGetLicenseServerStatus,
  useSyncLicenseServer,
} from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';
import { useToastMessage } from '../../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../../utils/apiError';
import { SettingsRow } from '../../../components/SettingsRow';
import { useRefreshLicenseQueries } from '../LicenseKeys/useRefreshLicenseQueries';
import en from './en.json';
import de from './de.json';

type Connection = 'registering' | 'connected-live' | 'idle' | 'unreachable';
const CONNECTION_COLORS: Record<Connection, 'success' | 'warning' | 'danger' | 'default'> = {
  registering: 'default',
  'connected-live': 'success',
  idle: 'success',
  unreachable: 'danger',
};

/** The connection to the license server: state, last sync, instance id, "Sync now" and the telemetry note. */
export function LicenseServerCard() {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const refreshLicenses = useRefreshLicenseQueries();
  const formatDate = useDateTimeFormatter({ showTime: true });
  const { data: status, isError } = useGetLicenseServerStatus(undefined, undefined, { refetchInterval: 30_000 });
  const { mutate: syncNow, isPending } = useSyncLicenseServer(undefined, {
    onSuccess(next) {
      queryClient.setQueryData(UseGetLicenseServerStatusKeyFn(), next);
      void refreshLicenses();
    },
    onError(error) {
      toast.error({ title: t('sync.failed'), description: getApiErrorMessage(error as ApiError) });
    },
  });

  return (
    <SettingsRow stacked label={t('label')} hint={t('hint')} data-testid="license-server-card">
      <div className="flex w-full min-w-0 flex-col gap-3">
        {isError && <StatusAlert status="danger" title={t('loadFailed')} />}
        {status && !status.enabled && <StatusAlert status="default">{t('disabled')}</StatusAlert>}
        {status?.enabled && (
          <>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">{t('connection.label')}</dt>
              <dd>
                <Chip size="sm" variant="soft" color={CONNECTION_COLORS[status.connection as Connection]}>
                  {t(`connection.${status.connection}`)}
                </Chip>
              </dd>
              <dt className="text-muted">{t('lastSync')}</dt>
              <dd>{status.lastSyncAt ? formatDate(status.lastSyncAt) : t('never')}</dd>
              <dt className="text-muted">{t('instanceId')}</dt>
              <dd className="break-all font-mono text-xs">{status.instanceId ?? t('noInstanceId')}</dd>
              <dt className="text-muted">{t('keyListVersion')}</dt>
              <dd>{status.keyListVersion}</dd>
            </dl>
            {status.connection === 'unreachable' && <p className="text-xs text-muted">{t('unreachableHint')}</p>}
            {status.lastError && (
              <StatusAlert status="warning" title={t('lastError')}>
                {status.lastErrorAt
                  ? t('lastErrorAt', { error: status.lastError, date: formatDate(status.lastErrorAt) })
                  : status.lastError}
              </StatusAlert>
            )}
            {hasPermission('system.settings.manage') && (
              <div>
                <Button variant="secondary" isPending={isPending} onPress={() => syncNow(undefined)}>
                  {t('sync.button')}
                </Button>
              </div>
            )}
          </>
        )}
        {status?.enabled && (
          <p className="text-xs text-muted" data-testid="license-server-telemetry-note">
            {t(status.telemetryEnabled ? 'telemetry.on' : 'telemetry.off')}{' '}
            <a href={t('telemetry.docsUrl')} target="_blank" rel="noreferrer" className="text-accent underline">
              {t('telemetry.docs')}
            </a>
          </p>
        )}
      </div>
    </SettingsRow>
  );
}

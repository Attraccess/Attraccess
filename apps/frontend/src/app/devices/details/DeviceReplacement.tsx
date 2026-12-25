import {
  useDevicesApplyReplacement,
  useDevicesGetReplacement,
  type ReplacementReportDto,
} from '@attraccess/react-query-client';
import { Button, DeviceReplacementReport, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { devicePath } from '../shared/devicePaths';
import { useDetailsTranslations } from './useDetailsTranslations';

/**
 * A device another one took over from, or the one that did: a link to the other, and the flows that still use the
 * replaced one until what stands in the way is solved.
 */
export function DeviceReplacement({ provider, deviceId }: Readonly<{ provider: string; deviceId: string }>) {
  const { t } = useDetailsTranslations();
  const overview = useDevicesGetReplacement({ path: { provider, deviceId } }, undefined, { retry: false });
  const apply = useDevicesApplyReplacement(undefined, { onSuccess: () => overview.refetch() });
  if (!overview.data) return null;
  const { replacedBy, replaces, pending } = overview.data;

  const retry = (report: ReplacementReportDto) => apply.mutate({ path: report.from, body: {} });

  return (
    <>
      {replacedBy && (
        <StatusAlert status="accent" title={t('replacement.replacedBy', { name: replacedBy.name })}>
          <Link
            to={devicePath({ provider: replacedBy.provider, id: replacedBy.deviceId })}
            className="text-accent hover:underline"
          >
            {t('replacement.open')}
          </Link>
        </StatusAlert>
      )}
      {replaces.map((device) => (
        <StatusAlert
          key={`${device.provider} ${device.deviceId}`}
          status="accent"
          title={t('replacement.replaces', { name: device.name, provider: device.providerName })}
        >
          <Link
            to={devicePath({ provider: device.provider, id: device.deviceId })}
            className="text-accent hover:underline"
          >
            {t('replacement.open')}
          </Link>
        </StatusAlert>
      ))}
      {pending.map((report) => (
        <StatusAlert
          key={`${report.from.provider} ${report.from.deviceId}`}
          status="warning"
          title={t('replacement.pending')}
          data-cy="device-replacement-pending"
        >
          <div className="flex flex-col items-start gap-3">
            <DeviceReplacementReport flows={report.flows} hidden={report.hidden} />
            <Button variant="secondary" isPending={apply.isPending} onPress={() => retry(report)}>
              {t('retry')}
            </Button>
          </div>
        </StatusAlert>
      ))}
      {apply.error ? (
        <StatusAlert status="danger" role="alert">
          {(apply.error as Error).message}
        </StatusAlert>
      ) : null}
    </>
  );
}

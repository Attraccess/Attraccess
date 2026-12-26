import {
  useDevicesApplyReplacement,
  useDevicesGetReplacement,
  type ReplacementReportDto,
} from '@attraccess/react-query-client';
import { Button, DeviceReplacementReport, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { deviceErrorText } from '../shared/deviceErrorText';
import { devicePath } from '../shared/devicePaths';
import { useRefreshDevices } from '../shared/useRefreshDevices';
import { useDetailsTranslations } from './useDetailsTranslations';

/**
 * A device another one took over from, or the one that did: a link to the other, and the flows that still use the
 * replaced one until what stands in the way is solved.
 */
export function DeviceReplacement({ provider, deviceId }: Readonly<{ provider: string; deviceId: string }>) {
  const { t, language } = useDetailsTranslations();
  const overview = useDevicesGetReplacement({ path: { provider, deviceId } }, undefined, { retry: false });
  const refreshDevices = useRefreshDevices();
  // The device, its flows and its attention banner change with the flows, and so does this overview.
  const apply = useDevicesApplyReplacement(undefined, { onSuccess: () => refreshDevices() });
  if (!overview.data) return null;
  const { replacedBy, replaces, pending } = overview.data;

  // The overview only looks at the flows: a write that failed is known from the try alone.
  const failed = (apply.data?.flows ?? []).filter(({ conflicts }) => conflicts.some(({ code }) => code === 'failed'));

  const retry = (report: ReplacementReportDto) => apply.mutate({ path: report.from, body: {} });

  return (
    <>
      {/* Both entries usually carry the same name: the provider tells them apart. */}
      {replacedBy && (
        <StatusAlert
          status="accent"
          title={t('replacement.replacedBy', { name: `${replacedBy.name} · ${replacedBy.providerName}` })}
        >
          <Link
            to={devicePath({ provider: replacedBy.provider, id: replacedBy.deviceId })}
            className="text-accent hover:underline"
          >
            {t('replacement.open', { provider: replacedBy.providerName })}
          </Link>
        </StatusAlert>
      )}
      {replaces.map((device) => (
        <StatusAlert
          key={`${device.provider} ${device.deviceId}`}
          status="accent"
          title={t('replacement.replaces', { name: device.name, provider: device.providerName })}
        >
          {t('replacement.settingsStay')}{' '}
          <Link
            to={devicePath({ provider: device.provider, id: device.deviceId })}
            className="text-accent hover:underline"
          >
            {t('replacement.open', { provider: device.providerName })}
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
      {failed.length > 0 && (
        <StatusAlert status="danger" role="alert" title={t('replacement.failed')}>
          <DeviceReplacementReport flows={failed} hidden={{ converted: 0, conflicts: 0 }} />
        </StatusAlert>
      )}
      {apply.error ? (
        <StatusAlert status="danger" role="alert">
          {deviceErrorText(apply.error, t('replacement.forbidden'), language)}
        </StatusAlert>
      ) : null}
    </>
  );
}

import { useDevicesGetFlows } from '@attraccess/react-query-client';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { FlowLink } from './FlowLink';
import { useSharedTranslations } from './useSharedTranslations';

interface FlowsUsingDeviceProps {
  provider: string;
  deviceId: string;
  /** Only the flows that use this of the device. */
  uses?: { state?: string; event?: string; action?: string };
}

/**
 * The flows that use a device, or one of its states, events or actions: what to know before it is removed. Asked for
 * when it is shown. A failure says so and stands in nobody's way.
 */
export function FlowsUsingDevice({ provider, deviceId, uses }: Readonly<FlowsUsingDeviceProps>) {
  const { t } = useSharedTranslations();
  const { data, isError, isFetching } = useDevicesGetFlows({ path: { provider, deviceId }, query: uses }, undefined, {
    staleTime: 0,
    retry: false,
  });

  if (isFetching) return <p data-cy="device-flows-loading">{t('flows.loading')}</p>;
  if (isError || !data) {
    return (
      <StatusAlert status="warning" title={t('flows.failed')}>
        {t('flows.failedText')}
      </StatusAlert>
    );
  }
  if (data.flows.length === 0) return <p data-cy="device-flows-none">{t('flows.none')}</p>;
  return (
    <div data-cy="device-flows">
      <p>{t('flows.usedBy', { count: data.flows.length })}</p>
      <ul className="max-h-40 list-disc overflow-y-auto pl-5 wrap-anywhere">
        {data.flows.map((flow) => (
          <li key={flow.id}>
            <FlowLink flow={flow} opensNewTab />
          </li>
        ))}
      </ul>
    </div>
  );
}

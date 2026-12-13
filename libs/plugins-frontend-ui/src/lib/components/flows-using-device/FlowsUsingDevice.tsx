import { useDevicesGetFlows } from '@attraccess/react-query-client';
import { useTranslations } from '../../i18n';
import { StatusAlert } from '../StatusAlert';
import de from './de.json';
import en from './en.json';
import { FlowLink } from './FlowLink';

interface FlowsUsingDeviceProps {
  /** `custom`, or the name of the plugin that provides the device. */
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
  const { t } = useTranslations({ en, de });
  const { data, isError, isFetching } = useDevicesGetFlows({ path: { provider, deviceId }, query: uses }, undefined, {
    staleTime: 0,
    retry: false,
  });

  if (isFetching) return <p data-cy="device-flows-loading">{t('loading')}</p>;
  if (isError || !data) {
    return (
      <StatusAlert status="warning" title={t('failed')} data-cy="device-flows-failed">
        {t('failedText')}
      </StatusAlert>
    );
  }
  if (data.flows.length === 0) return <p data-cy="device-flows-none">{t('none')}</p>;
  return (
    <div data-cy="device-flows">
      <p>{t('usedBy', { count: data.flows.length })}</p>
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

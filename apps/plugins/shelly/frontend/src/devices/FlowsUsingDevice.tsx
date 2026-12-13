import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useEffect, useState } from 'react';
import { getFlowsUsingDevice, type FlowUsingDevice } from '../api';
import { useShellyTranslations } from '../i18n';

/** The flows that use a device, asked for when it is shown. A failure says so and stands in nobody's way. */
export function FlowsUsingDevice({ hardwareId }: Readonly<{ hardwareId: string }>) {
  const { t } = useShellyTranslations();
  const [flows, setFlows] = useState<FlowUsingDevice[] | 'loading' | 'failed'>('loading');

  useEffect(() => {
    let shown = true;
    setFlows('loading');
    getFlowsUsingDevice(hardwareId).then(
      (loaded) => shown && setFlows(loaded),
      () => shown && setFlows('failed'),
    );
    return () => {
      shown = false;
    };
  }, [hardwareId]);

  if (flows === 'loading') return <p data-cy="shelly-delete-flows-loading">{t('devices.flows.loading')}</p>;
  if (flows === 'failed') {
    return (
      <StatusAlert status="warning" title={t('devices.flows.failed')} data-cy="shelly-delete-flows-failed">
        {t('devices.flows.failedText')}
      </StatusAlert>
    );
  }
  if (flows.length === 0) return <p data-cy="shelly-delete-flows-none">{t('devices.flows.none')}</p>;
  return (
    <div data-cy="shelly-delete-flows">
      <p>{t('devices.flows.usedBy')}</p>
      <ul className="sh:max-h-40 sh:list-disc sh:overflow-y-auto sh:pl-5 sh:wrap-anywhere">
        {flows.map(({ id, name, resourceName }) => (
          <li key={id}>
            {resourceName === null ? name : t('devices.flows.inResource', { flow: name, resource: resourceName })}
          </li>
        ))}
      </ul>
    </div>
  );
}

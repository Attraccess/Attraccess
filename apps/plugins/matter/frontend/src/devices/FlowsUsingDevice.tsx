import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { useMatterTranslations } from '../i18n';
import { useMatterResource } from '../useMatterResource';
import { getFlowsUsingDevice } from './api';

/** The flows that use a device, asked for when it is shown. A failure says so and stands in nobody's way. */
export function FlowsUsingDevice({ nodeId }: Readonly<{ nodeId: string }>) {
  const { t } = useMatterTranslations();
  const load = useCallback(() => getFlowsUsingDevice(nodeId), [nodeId]);
  const flows = useMatterResource(load, true);
  if (flows.failure) {
    return (
      <StatusAlert status="warning" title={t('devices.remove.flows.failed')} data-cy="matter-remove-flows-failed">
        {t('devices.remove.flows.failedText')}
      </StatusAlert>
    );
  }
  if (!flows.data) return <p data-cy="matter-remove-flows-loading">{t('devices.remove.flows.loading')}</p>;
  if (flows.data.length === 0) return <p data-cy="matter-remove-flows-none">{t('devices.remove.flows.none')}</p>;
  return (
    <div data-cy="matter-remove-flows">
      <p>{t('devices.remove.flows.usedBy')}</p>
      <ul className="mt:max-h-40 mt:list-disc mt:overflow-y-auto mt:pl-5 mt:wrap-anywhere">
        {flows.data.map(({ id, name, resourceName }) => (
          <li key={id}>
            {resourceName === null
              ? name
              : t('devices.remove.flows.inResource', { flow: name, resource: resourceName })}
          </li>
        ))}
      </ul>
    </div>
  );
}

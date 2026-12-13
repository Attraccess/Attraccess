import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useFlowsUsingControllerQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

/** The flows that use a controller, asked for when it is shown. A failure says so and does not block the removal. */
export function FlowsUsingController({ controllerId }: { controllerId: number }) {
  const { t } = useWagoTranslations();
  const { data: flows, isError } = useFlowsUsingControllerQuery(controllerId);

  if (isError) {
    return (
      <StatusAlert status="warning" title={t('remove.flows.failed')}>
        {t('remove.flows.failedText')}
      </StatusAlert>
    );
  }
  if (!flows) return <p>{t('remove.flows.loading')}</p>;
  if (flows.length === 0) return <p>{t('remove.flows.none')}</p>;
  return (
    <div>
      <p>{t('remove.flows.usedBy')}</p>
      <ul
        aria-label={t('remove.flows.usedBy')}
        className="wg:max-h-40 wg:list-disc wg:overflow-y-auto wg:pl-5 wg:wrap-anywhere"
      >
        {flows.map(({ id, name, resourceName }) => (
          <li key={id}>
            {resourceName === null ? name : t('remove.flows.inResource', { flow: name, resource: resourceName })}
          </li>
        ))}
      </ul>
    </div>
  );
}

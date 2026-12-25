import { Button, FlowLink, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useShellyTranslations } from '../i18n';
import type { HostDevice } from './api';

interface Props {
  /** Undefined while they are not known. */
  flows: HostDevice['flows'] | undefined;
  failed: boolean;
  onRetry(): void;
}

/** The flows a switch changes. */
export function ShellyFlows({ flows, failed, onRetry }: Props) {
  const { t } = useShellyTranslations();
  if (!flows && failed) {
    return (
      <>
        <StatusAlert status="danger" role="alert">
          {t('zigbee.flowsError')}
        </StatusAlert>
        <Button variant="secondary" onPress={onRetry}>
          {t('zigbee.retry')}
        </Button>
      </>
    );
  }
  if (!flows) return <p>{t('zigbee.flowsLoading')}</p>;
  if (flows.length === 0) return <p>{t('zigbee.noFlows')}</p>;
  return (
    <div className="sh:flex sh:flex-col sh:gap-1">
      <p>{t('zigbee.flows')}</p>
      <ul className="sh:list-disc sh:pl-5">
        {flows.map((flow) => (
          <li key={flow.id}>
            <FlowLink flow={flow} opensNewTab />
          </li>
        ))}
      </ul>
    </div>
  );
}

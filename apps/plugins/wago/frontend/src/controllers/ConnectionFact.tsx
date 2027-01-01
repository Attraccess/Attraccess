import { Spinner } from '@heroui/react';
import type { ControllerManagement } from '../../../shared/management';
import { useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

/** The "Connection" row: where the controller is and which MQTT server it uses. */
export function ConnectionFact({ management }: { management: ControllerManagement }) {
  const { t } = useWagoTranslations();
  const server = useMqttServersQuery().data?.find((candidate) => candidate.id === management.mqttServerId)?.name;
  const { address } = management;
  return (
    <div>
      <dt className="wg:text-sm wg:text-muted">{t('management.connection.label')}</dt>
      <dd>
        {address && server
          ? t('management.connection.via', { address, server })
          : (address ?? server ?? t('management.connection.unknown'))}
        {management.connection.state === 'changing' && (
          <span role="status" className="wg:flex wg:items-center wg:gap-2 wg:text-sm wg:text-muted">
            <Spinner size="sm" aria-hidden />
            {t('management.connection.changing')}
          </span>
        )}
      </dd>
    </div>
  );
}

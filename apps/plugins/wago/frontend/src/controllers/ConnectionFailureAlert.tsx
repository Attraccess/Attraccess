import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { ControllerManagement } from '../../../shared/management';
import { useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

/** A connection change that did not go through, and whether the old connection is back. */
export function ConnectionFailureAlert({
  management,
  onChangeConnection,
}: {
  management: ControllerManagement;
  onChangeConnection: () => void;
}) {
  const { t } = useWagoTranslations();
  const current = useMqttServersQuery().data?.find((server) => server.id === management.mqttServerId)?.name;
  const { failure } = management.connection;
  if (management.connection.state !== 'failed' || !failure) return null;
  return (
    <div className="wg:flex wg:flex-col wg:items-start wg:gap-2">
      <StatusAlert status="danger" title={t('management.connection.failedTitle')} role="alert">
        {t(failure.restored ? 'management.connection.restored' : 'management.connection.notRestored', {
          target: failure.mqttServerName,
          current: current ?? t('management.connection.unknown'),
        })}
      </StatusAlert>
      <Button onPress={onChangeConnection}>{t('management.connection.change')}</Button>
    </div>
  );
}

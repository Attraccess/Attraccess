import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { ControllerManagement } from '../../../shared/management';
import { useMqttServersQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

type ConnectionFailure = NonNullable<ControllerManagement['connection']['failure']>;

/** Only a controller that did not report back had trouble with the MQTT server; otherwise the change itself broke off. */
function failureText({ reason, restored, mqttServerName }: ConnectionFailure, current: string | undefined) {
  if (reason !== 'not-reported') return restored ? 'interruptedRestored' : 'interruptedNotRestored';
  if (mqttServerName === current) return restored ? 'loginRestored' : 'loginNotRestored';
  return restored ? 'restored' : 'notRestored';
}

/** A connection change that did not go through, and whether the old connection is back. */
export function ConnectionFailureAlert({
  management,
  isDisabled,
  onChangeConnection,
}: {
  management: ControllerManagement;
  isDisabled: boolean;
  onChangeConnection: () => void;
}) {
  const { t } = useWagoTranslations();
  const current = useMqttServersQuery().data?.find((server) => server.id === management.mqttServerId)?.name;
  const { failure } = management.connection;
  if (management.connection.state !== 'failed' || !failure) return null;
  return (
    <div className="wg:flex wg:flex-col wg:items-start wg:gap-2">
      <StatusAlert status="danger" title={t('management.connection.failedTitle')} role="alert">
        {t(`management.connection.${failureText(failure, current)}`, {
          target: failure.mqttServerName,
          current: current ?? t('management.connection.unknown'),
        })}
      </StatusAlert>
      <Button isDisabled={isDisabled} onPress={onChangeConnection}>
        {t('management.connection.change')}
      </Button>
    </div>
  );
}

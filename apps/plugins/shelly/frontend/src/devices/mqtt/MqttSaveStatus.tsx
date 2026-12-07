import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { RefreshCwIcon } from 'lucide-react';
import { useShellyTranslations } from '../../i18n';
import type { MqttPollPhase } from './useMqttConnectionPoll';

/** What happened after a save: waiting for the restarted device, connected, or not connected in time. */
export function MqttSaveStatus({
  phase,
  savedOff,
  onRecheck,
}: {
  phase: MqttPollPhase;
  /** The save switched MQTT off: there is no connection to wait for. */
  savedOff: boolean;
  onRecheck: () => void;
}) {
  const { t } = useShellyTranslations();
  if (savedOff) {
    return (
      <StatusAlert status="success" title={t('mqtt.saved')} data-cy="shelly-mqtt-saved-off">
        {t('mqtt.savedOff')}
      </StatusAlert>
    );
  }
  if (phase === 'idle') return null;
  if (phase === 'waiting') {
    return (
      <StatusAlert status="accent" title={t('mqtt.saved')} data-cy="shelly-mqtt-waiting">
        <span className="sh:flex sh:items-center sh:gap-2">
          <Spinner size="sm" color="accent" />
          {t('mqtt.waiting')}
        </span>
      </StatusAlert>
    );
  }
  if (phase === 'connected') {
    return (
      <StatusAlert status="success" title={t('mqtt.connectedTitle')} data-cy="shelly-mqtt-connected">
        {t('mqtt.connectedMessage')}
      </StatusAlert>
    );
  }
  return (
    <StatusAlert status="warning" title={t('mqtt.timeoutTitle')} data-cy="shelly-mqtt-timeout">
      <span className="sh:flex sh:flex-col sh:items-start sh:gap-2">
        {t('mqtt.timeoutMessage')}
        <Button size="sm" variant="secondary" onPress={onRecheck} data-cy="shelly-mqtt-recheck">
          <RefreshCwIcon className="sh:h-4 sh:w-4" /> {t('mqtt.recheck')}
        </Button>
      </span>
    </StatusAlert>
  );
}

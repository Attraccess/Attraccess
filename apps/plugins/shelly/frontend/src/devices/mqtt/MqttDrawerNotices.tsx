import { StatusAlert, type TranslationMessage } from '@attraccess/plugins-frontend-ui';
import type { MqttProvisioning } from '../../api';
import { useShellyTranslations } from '../../i18n';
import { MqttSaveStatus } from './MqttSaveStatus';
import type { MqttPollPhase } from './useMqttConnectionPoll';

/** The outcome area at the top of the MQTT drawer, announced to screen readers: error, revoke warning, save status. */
export function MqttDrawerNotices({
  error,
  loaded,
  revokeFailed,
  restartUnconfirmed,
  phase,
  savedOff,
  onRecheck,
}: {
  error: string | TranslationMessage | null;
  /** The device settings were read: an error is then a failed save, not a failed read. */
  loaded: boolean;
  revokeFailed: MqttProvisioning | null;
  /** The device did not confirm the restart that applies the saved settings. */
  restartUnconfirmed: boolean;
  phase: MqttPollPhase;
  savedOff: boolean;
  onRecheck: () => void;
}) {
  const { t, tMessage } = useShellyTranslations();
  return (
    <div role="status" aria-live="polite" className="sh:flex sh:flex-col sh:gap-4 sh:empty:hidden">
      {error && (
        <StatusAlert status="danger" title={loaded ? t('mqtt.error') : t('mqtt.loadError')} data-cy="shelly-mqtt-error">
          {tMessage(error)}
        </StatusAlert>
      )}
      {revokeFailed && (
        <StatusAlert status="warning" title={t('mqtt.revokeFailedTitle')} data-cy="shelly-mqtt-revoke-failed">
          {t('mqtt.revokeFailed', { username: revokeFailed.username })}
        </StatusAlert>
      )}
      {restartUnconfirmed && (
        <StatusAlert
          status="warning"
          title={t('mqtt.restartUnconfirmedTitle')}
          data-cy="shelly-mqtt-restart-unconfirmed"
        >
          {t('mqtt.restartUnconfirmed')}
        </StatusAlert>
      )}
      <MqttSaveStatus phase={phase} savedOff={savedOff} onRecheck={onRecheck} />
    </div>
  );
}

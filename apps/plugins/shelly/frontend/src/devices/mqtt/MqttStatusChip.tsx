import { Chip } from '@heroui/react';
import type { ShellyMqttState } from '../../api';
import { useShellyTranslations } from '../../i18n';

/** Connected / Not connected / MQTT off, as the device reports it. */
export function MqttStatusChip({ state }: { state: Pick<ShellyMqttState, 'enabled' | 'connected'> }) {
  const { t } = useShellyTranslations();
  const { key, color } = !state.enabled
    ? { key: 'mqtt.status.off', color: 'default' as const }
    : state.connected
      ? { key: 'mqtt.status.connected', color: 'success' as const }
      : { key: 'mqtt.status.disconnected', color: 'warning' as const };
  return (
    <Chip variant="soft" color={color} size="sm" className="sh:whitespace-nowrap" data-cy="shelly-mqtt-status">
      {t(key)}
    </Chip>
  );
}

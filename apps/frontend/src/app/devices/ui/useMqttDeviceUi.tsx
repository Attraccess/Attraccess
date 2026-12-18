import { MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import type { PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { RadioIcon } from 'lucide-react';
import { useMemo } from 'react';
import { AddMqttDevice } from '../custom/AddMqttDevice';
import { MqttDeviceDefinition } from '../custom/MqttDeviceDefinition';
import de from './de.json';
import en from './en.json';

/** MQTT devices plug into the device pages like a plugin does. */
export function useMqttDeviceUi(): PluginDeviceUi {
  const { t } = useTranslations({ en, de });
  return useMemo(
    () => ({
      provider: MQTT_DEVICE_PROVIDER,
      providerName: t('mqtt.name'),
      kinds: [
        {
          provider: MQTT_DEVICE_PROVIDER,
          name: t('mqtt.name'),
          description: t('mqtt.description'),
          icon: <RadioIcon className="size-5" />,
          keywords: ['mqtt', 'broker', 'home assistant', 'zigbee2mqtt', 'tasmota', 'esphome', 'discovery', 'template'],
          render: ({ onAdded, onCancel }) => <AddMqttDevice onAdded={onAdded} onCancel={onCancel} />,
        },
      ],
      sections: [
        {
          key: 'definition',
          title: t('definition'),
          layout: 'bare',
          render: ({ deviceId, onSaved }) => <MqttDeviceDefinition deviceId={deviceId} onSaved={onSaved} />,
        },
      ],
    }),
    [t],
  );
}

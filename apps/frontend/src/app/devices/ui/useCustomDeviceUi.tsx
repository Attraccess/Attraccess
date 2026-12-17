import type { PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import { PenLineIcon, SearchIcon } from 'lucide-react';
import { useMemo } from 'react';
import { CustomDeviceDefinition } from '../custom/CustomDeviceDefinition';
import { FindDevices } from '../start/FindDevices';
import { NewDevice } from '../start/NewDevice';
import de from './de.json';
import en from './en.json';

/** Self-defined HTTP and MQTT devices plug into the device pages like every plugin does. */
export function useCustomDeviceUi(): PluginDeviceUi {
  const { t } = useTranslations({ en, de });
  return useMemo(
    () => ({
      provider: CUSTOM_DEVICE_PROVIDER,
      providerName: t('custom.provider'),
      addOptions: [
        {
          key: 'new',
          title: t('custom.new.title'),
          description: t('custom.new.description'),
          icon: <PenLineIcon className="size-5" />,
          keywords: ['http', 'mqtt', 'rest', 'template', 'custom', 'self-defined'],
          render: ({ onAdded, onCancel }) => <NewDevice onAdded={onAdded} onCancel={onCancel} />,
        },
        {
          key: 'find',
          title: t('custom.find.title'),
          description: t('custom.find.description'),
          icon: <SearchIcon className="size-5" />,
          keywords: ['mqtt', 'home assistant', 'zigbee2mqtt', 'tasmota', 'discovery'],
          render: ({ onAdded, onCancel }) => <FindDevices onAdded={onAdded} onCancel={onCancel} />,
        },
      ],
      sections: [
        {
          key: 'definition',
          title: t('custom.definition'),
          layout: 'bare',
          render: ({ deviceId, onSaved }) => <CustomDeviceDefinition deviceId={deviceId} onSaved={onSaved} />,
        },
      ],
    }),
    [t],
  );
}

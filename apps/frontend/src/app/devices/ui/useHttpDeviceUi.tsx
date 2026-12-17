import { HTTP_DEVICE_PROVIDER } from '@attraccess/application-models';
import type { PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { GlobeIcon } from 'lucide-react';
import { useMemo } from 'react';
import { AddHttpDevice } from '../custom/AddHttpDevice';
import { HttpDeviceDefinition } from '../custom/HttpDeviceDefinition';
import de from './de.json';
import en from './en.json';

/** HTTP devices plug into the device pages like a plugin does. */
export function useHttpDeviceUi(): PluginDeviceUi {
  const { t } = useTranslations({ en, de });
  return useMemo(
    () => ({
      provider: HTTP_DEVICE_PROVIDER,
      providerName: t('http.name'),
      kinds: [
        {
          provider: HTTP_DEVICE_PROVIDER,
          name: t('http.name'),
          description: t('http.description'),
          icon: <GlobeIcon className="size-5" />,
          keywords: ['http', 'rest', 'api', 'url', 'template', 'custom'],
          render: ({ onAdded, onCancel }) => <AddHttpDevice onAdded={onAdded} onCancel={onCancel} />,
        },
      ],
      sections: [
        {
          key: 'definition',
          title: t('definition'),
          layout: 'bare',
          render: ({ deviceId, onSaved }) => <HttpDeviceDefinition deviceId={deviceId} onSaved={onSaved} />,
        },
      ],
    }),
    [t],
  );
}

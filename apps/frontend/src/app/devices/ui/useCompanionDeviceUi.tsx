import type { PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { MonitorIcon } from 'lucide-react';
import { useMemo } from 'react';
import { AddCompanionDevice } from '../companion/AddCompanionDevice';
import { CompanionSettings } from '../companion/CompanionSettings';
import { COMPANION_DEVICE_PROVIDER } from '../shared/companionDeviceProvider';
import de from './de.json';
import en from './en.json';

/** PCs and iPads with the Companion app plug into the device pages like a plugin does. */
export function useCompanionDeviceUi(): PluginDeviceUi {
  const { t } = useTranslations({ en, de });
  return useMemo(
    () => ({
      provider: COMPANION_DEVICE_PROVIDER,
      providerName: 'Companion',
      kinds: [
        {
          provider: COMPANION_DEVICE_PROVIDER,
          name: t('companion.name'),
          description: t('companion.description'),
          icon: <MonitorIcon className="size-5" />,
          keywords: [
            'companion',
            'pc',
            'computer',
            'windows',
            'mac',
            'macos',
            'linux',
            'desktop',
            'ipad',
            'ipados',
            'tablet',
          ],
          // The API gives the downloads only to those who hold it.
          isVisible: (auth) => auth?.effectivePermissions.includes('system.settings.manage') ?? false,
          render: ({ onAdded, onCancel }) => <AddCompanionDevice onAdded={onAdded} onCancel={onCancel} />,
        },
      ],
      sections: [
        {
          key: 'companion',
          title: 'Companion',
          render: ({ deviceId, onSaved }) => <CompanionSettings deviceId={deviceId} onSaved={onSaved} />,
        },
      ],
    }),
    [t],
  );
}

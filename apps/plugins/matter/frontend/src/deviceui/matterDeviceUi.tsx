import { hasPluginAuthPermission, type PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';
import { CableIcon } from 'lucide-react';
import { MATTER_DEVICES_COMMISSION } from '../../../backend/permission-keys';
import de from '../de.json';
import en from '../en.json';
import { currentMatterPermissions } from '../permissions';
import { AddMatterDevice } from './AddMatterDevice';
import { DetailsTab } from './DetailsTab';
import { EndpointsTab } from './EndpointsTab';
import { FabricMembershipSection } from './FabricMembershipSection';
import { HistoryTab } from './HistoryTab';

/** The pieces the plugin plugs into the host's device pages. `language`: the user interface's. */
export function matterDeviceUi(language: string): PluginDeviceUi {
  const text = (language === 'de' ? de : en).deviceUi;
  return {
    provider: 'matter',
    providerName: 'Matter',
    kinds: [
      {
        provider: 'matter',
        name: text.add.name,
        description: text.add.description,
        icon: <CableIcon className="mt:h-5 mt:w-5" />,
        keywords: ['matter', 'thread', 'qr', 'setup code', 'bluetooth', 'commissioning'],
        isVisible: (auth) => hasPluginAuthPermission(auth, MATTER_DEVICES_COMMISSION),
        render: ({ onAdded, onCancel }) => <AddMatterDevice onAdded={onAdded} onCancel={onCancel} />,
      },
    ],
    sections: [
      {
        key: 'fabric',
        title: text.sections.fabric,
        isVisible: () => currentMatterPermissions().canCommission,
        render: ({ deviceId, device, onSaved }) => (
          <FabricMembershipSection nodeId={deviceId} name={device.name} onChanged={onSaved} />
        ),
      },
    ],
    tabs: [
      {
        key: 'endpoints',
        title: text.tabs.endpoints,
        isVisible: () => currentMatterPermissions().canRead,
        render: ({ deviceId }) => <EndpointsTab key={deviceId} nodeId={deviceId} />,
      },
      {
        // An unknown tab shows the Overview; the key is `node`, so it never collides with an old `details` link.
        key: 'node',
        title: text.tabs.details,
        isVisible: () => currentMatterPermissions().canRead,
        render: ({ deviceId }) => <DetailsTab key={deviceId} nodeId={deviceId} />,
      },
      {
        key: 'history',
        title: text.tabs.history,
        isVisible: () => currentMatterPermissions().canRead,
        render: ({ deviceId }) => <HistoryTab key={deviceId} nodeId={deviceId} />,
      },
    ],
  };
}

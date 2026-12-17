import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { PluginDeviceUi } from '@attraccess/plugins-frontend-sdk';
import { wagoTranslations } from '../i18n';
import { ControllerHistory } from '../front-panel/ControllerHistory';
import { WagoLogoIcon } from '../shared/WagoLogoIcon';
import { WagoAddController } from './WagoAddController';
import { WagoConfigurationTab } from './WagoConfigurationTab';
import { WagoControllerSection } from './WagoControllerSection';

/** The UI language the app shows right now, read when the host asks, as the plugin has no component to hook into. */
export const deviceUiText = () =>
  wagoTranslations[useTranslationState.getState().language === 'de' ? 'de' : 'en'].deviceUi;

/** What the WAGO plugin adds to the pages for devices: adding a controller, its settings, configuration and history. */
export function getWagoDeviceUi(): PluginDeviceUi {
  const text = deviceUiText();
  return {
    provider: 'wago',
    providerName: text.providerName,
    addOptions: [
      {
        key: 'controller',
        title: text.add.title,
        description: text.add.description,
        icon: <WagoLogoIcon size={20} />,
        keywords: text.add.keywords.split(', '),
        render: ({ onAdded, onCancel }) => <WagoAddController onAdded={onAdded} onCancel={onCancel} />,
      },
    ],
    sections: [
      {
        key: 'controller',
        title: text.section.controller,
        render: ({ deviceId }) => <WagoControllerSection deviceId={deviceId} />,
      },
    ],
    tabs: [
      {
        key: 'configuration',
        title: text.tabs.configuration,
        render: ({ deviceId }) => <WagoConfigurationTab deviceId={deviceId} />,
      },
      {
        key: 'history',
        title: text.tabs.history,
        render: ({ deviceId }) => <ControllerHistory deviceId={deviceId} />,
      },
    ],
  };
}

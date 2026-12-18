import { isCustomDeviceProvider } from '@attraccess/application-models';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { Card } from '@heroui/react';
import { GeneralCard } from '../settings/GeneralCard';
import { toPluginDevice } from '../toPluginDevice';
import { useDeviceUis } from '../../ui/useDeviceUis';
import { useRefreshDevices } from '../../shared/useRefreshDevices';
import { PluginPart } from './PluginPart';
import { PluginRender } from './PluginRender';

/** "General" first (not for HTTP and MQTT devices, their form has the name), then the cards the provider's plugin plugs in, each with its own form and Save. */
export function SettingsTab({ device }: Readonly<{ device: DeviceDetailsDto }>) {
  const owner = useDeviceUis().find(({ ui }) => ui.provider === device.provider);
  const refresh = useRefreshDevices();
  const plugged = toPluginDevice(device);
  const context = { deviceId: device.id, device: plugged, onSaved: () => void refresh() };
  const sections = (owner?.ui.sections ?? []).filter((section) => {
    try {
      return section.isVisible?.(plugged) ?? true;
    } catch {
      return false;
    }
  });

  return (
    <div className="flex flex-col gap-6" data-cy="device-settings">
      {/* The form of an HTTP or MQTT device has the name in its Device card: two fields would say the same. */}
      {!isCustomDeviceProvider(device.provider) && <GeneralCard key={device.name} device={device} />}
      {owner &&
        sections.map((section) => (
          <PluginPart key={section.key} owner={owner} slot="device.section" partKey={section.key}>
            {section.layout === 'bare' ? (
              <PluginRender render={() => section.render(context)} />
            ) : (
              <Card data-cy={`device-section-${section.key}`}>
                <Card.Header>
                  <Card.Title className="text-base">{section.title}</Card.Title>
                </Card.Header>
                <Card.Content>
                  <PluginRender render={() => section.render(context)} />
                </Card.Content>
              </Card>
            )}
          </PluginPart>
        ))}
    </div>
  );
}

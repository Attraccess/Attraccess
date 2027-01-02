import { isCustomDeviceProvider } from '@attraccess/application-models';
import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { Card } from '@heroui/react';
import { memo, useCallback, useMemo } from 'react';
import { GeneralCard } from '../settings/GeneralCard';
import { InterruptionCard } from '../settings/InterruptionCard';
import { PictureCard } from '../settings/PictureCard';
import { useDeviceUis } from '../../ui/useDeviceUis';
import { useRefreshDevices } from '../../shared/useRefreshDevices';
import { PluginPart } from './PluginPart';
import { PluginRender } from './PluginRender';

interface SettingsTabProps {
  /** Kept while it does not change (`usePluginDevice`): live values do not render the forms again. */
  device: PluginDeviceDetails;
  /** Core's own, so it is not part of what plugins are handed. */
  picture: DeviceDetailsDto['picture'];
}

/** "General" first (not for HTTP and MQTT devices, their form has the name), "Picture", "After an interruption", then the cards the provider's plugin plugs in, each with its own form and Save. */
export const SettingsTab = memo(function SettingsTab({ device, picture }: Readonly<SettingsTabProps>) {
  const owner = useDeviceUis().find(({ ui }) => ui.provider === device.provider);
  const refresh = useRefreshDevices();
  const onSaved = useCallback(() => void refresh(), [refresh]);
  const context = useMemo(() => ({ deviceId: device.id, device, onSaved }), [device, onSaved]);
  const sections = (owner?.ui.sections ?? []).filter((section) => {
    try {
      return section.isVisible?.(device) ?? true;
    } catch {
      return false;
    }
  });

  return (
    <div className="flex flex-col gap-6" data-cy="device-settings">
      {/* The form of an HTTP or MQTT device has the name in its General card: two fields would say the same. */}
      {!isCustomDeviceProvider(device.provider) && <GeneralCard key={device.name} device={device} />}
      <PictureCard device={device} picture={picture} />
      <InterruptionCard key={`${device.provider}/${device.id}`} device={device} />
      {owner &&
        sections.map((section) => (
          <PluginPart key={section.key} owner={owner} slot="device.section" partKey={section.key}>
            {section.layout === 'bare' ? (
              <PluginRender render={() => section.render(context)} />
            ) : (
              <Card data-cy={`device-section-${section.key}`}>
                <Card.Header>
                  <Card.Title className="text-base" render={({ children, ...props }) => <h2 {...props}>{children}</h2>}>
                    {section.title}
                  </Card.Title>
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
});

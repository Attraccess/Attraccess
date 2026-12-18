import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { DeviceAttention } from '../DeviceAttention';
import { PartOverview } from '../overview/PartOverview';
import { useDetailsTranslations } from '../useDetailsTranslations';
import type { SeenEvent } from '../useDeviceLive';

interface OverviewTabProps {
  device: DeviceDetailsDto;
  seen: readonly SeenEvent[];
  isLive: boolean;
}

/** What the device reports now, what can be tried on it and what it reported lately. */
export function OverviewTab({ device, seen, isLive }: Readonly<OverviewTabProps>) {
  const { t } = useDetailsTranslations();
  const parts = device.parts.filter(
    ({ states, events, actions }) => states.length + events.length + actions.length > 0,
  );
  return (
    <div className="flex flex-col gap-6" data-cy="device-overview">
      <DeviceAttention attention={device.attention} />
      {parts.map((part) => (
        <PartOverview
          key={part.key}
          provider={device.provider}
          deviceId={device.id}
          deviceName={device.name}
          part={part}
          seen={seen}
          isLive={isLive}
        />
      ))}
      {parts.length === 0 && !device.missing && <p className="text-sm text-muted">{t('nothing')}</p>}
    </div>
  );
}

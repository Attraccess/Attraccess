import { HTTP_DEVICE_PROVIDER } from '@attraccess/application-models';
import type { DevicePartDto } from '@attraccess/react-query-client';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { MAIN_PART } from '../../shared/deviceValueName';
import type { SeenEvent } from '../useDeviceLive';
import { ActionsCard } from './ActionsCard';
import { EventsCard } from './EventsCard';
import { ValuesCard } from './ValuesCard';

interface PartOverviewProps {
  provider: string;
  deviceId: string;
  deviceName: string;
  part: DevicePartDto;
  seen: readonly SeenEvent[];
  isLive: boolean;
}

/** One part of a device (the whole device when it has no parts): its values, actions to test and events. */
export function PartOverview({ provider, deviceId, deviceName, part, seen, isLive }: Readonly<PartOverviewProps>) {
  const language = useTranslationState((state) => state.language);
  // The main part is the device itself and has no heading: its cards are the page's second level.
  const isNamed = part.key !== MAIN_PART;
  const level = isNamed ? 3 : 2;
  return (
    <section className="flex flex-col gap-4" data-cy={`device-part-${part.key}`}>
      {isNamed && <h2 className="text-lg font-semibold wrap-anywhere">{part.name[language]}</h2>}
      {part.states.length > 0 && (
        <ValuesCard provider={provider} deviceId={deviceId} part={part} isLive={isLive} level={level} />
      )}
      {part.actions.length > 0 && (
        <ActionsCard provider={provider} deviceId={deviceId} deviceName={deviceName} part={part} level={level} />
      )}
      {/* An HTTP device reports no events: it is only asked. */}
      {provider !== HTTP_DEVICE_PROVIDER && part.events.length > 0 && (
        <EventsCard part={part} seen={seen} level={level} />
      )}
    </section>
  );
}

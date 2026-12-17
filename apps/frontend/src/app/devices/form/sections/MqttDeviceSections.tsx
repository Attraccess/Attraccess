import { ActionsSection } from './ActionsSection';
import { AvailabilitySection } from './AvailabilitySection';
import { DeviceSection } from './DeviceSection';
import { EventsSection } from './EventsSection';
import { MqttServerSection } from './MqttServerSection';
import { StatesSection } from './StatesSection';

/** What an MQTT device is made of: its server, whether it is online, what it reports, what happens and what it does. */
export function MqttDeviceSections() {
  return (
    <>
      <DeviceSection />
      <MqttServerSection />
      <AvailabilitySection />
      <StatesSection />
      <EventsSection />
      <ActionsSection />
    </>
  );
}

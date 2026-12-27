import type { DraftSectionsProps } from '../DeviceForm';
import { changerOf } from '../model/changerOf';
import type { MqttDeviceDraft } from '../model/mqttDraft';
import { LiveSamplesProvider } from '../samples/LiveSamplesProvider';
import { ActionsSection } from './ActionsSection';
import { AvailabilitySection } from './AvailabilitySection';
import { DeviceSection } from './DeviceSection';
import { EventsSection } from './EventsSection';
import { MqttServerSection } from './MqttServerSection';
import { MQTT_ACTION_PARTS, MQTT_STATE_PARTS } from './mqttParts';
import { StatesSection } from './StatesSection';

/**
 * What an MQTT device is made of: its server, whether it is online, what it reports, what happens and what it does.
 * Its fields suggest from the messages heard on the server.
 */
export function MqttDeviceSections({ draft, change }: Readonly<DraftSectionsProps<MqttDeviceDraft>>) {
  const changeOf = changerOf(change);
  const patch = (next: Partial<MqttDeviceDraft>) => change((all) => ({ ...all, ...next }));
  return (
    <LiveSamplesProvider serverId={draft.serverId}>
      <DeviceSection draft={draft} onChange={patch} />
      <MqttServerSection serverId={draft.serverId} onChange={(serverId) => patch({ serverId })} />
      <AvailabilitySection availability={draft.availability} onChange={changeOf('availability')} />
      <StatesSection
        states={draft.states}
        actions={draft.actions}
        onChange={changeOf('states')}
        parts={MQTT_STATE_PARTS}
      />
      <EventsSection events={draft.events} onChange={changeOf('events')} />
      <ActionsSection
        actions={draft.actions}
        states={draft.states}
        onChange={changeOf('actions')}
        parts={MQTT_ACTION_PARTS}
      />
    </LiveSamplesProvider>
  );
}

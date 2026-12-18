import type { MqttDeviceRecord } from '@attraccess/application-models';
import type { DeviceDescription, DeviceHealth } from '@attraccess/plugins-backend-sdk';
import { actionOf, deviceOf, eventOf, stateOf, UNKNOWN } from './description';

/** An MQTT device as the flow nodes and the Devices page see it: values come by message, a reply confirms. */
export const mqttDescriptionOf = (
  { id, name, definition }: Pick<MqttDeviceRecord, 'id' | 'name' | 'definition'>,
  health: DeviceHealth = UNKNOWN,
): DeviceDescription =>
  deviceOf(
    { id, name },
    definition,
    {
      states: definition.states.map((state) => stateOf(state, false)),
      events: definition.events.map(eventOf),
      actions: definition.actions.map((action) => {
        const replied = action.request.reply !== null;
        return actionOf(action, definition.type, { confirms: replied, queued: replied });
      }),
    },
    health,
  );

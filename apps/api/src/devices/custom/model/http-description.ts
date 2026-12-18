import type { HttpDeviceRecord } from '@attraccess/application-models';
import type { DeviceDescription, DeviceHealth } from '@attraccess/plugins-backend-sdk';
import { actionOf, deviceOf, stateOf, UNKNOWN } from './description';

/** An HTTP device as the flow nodes and the Devices page see it: every state can be asked for, an answer confirms. */
export const httpDescriptionOf = (
  { id, name, definition }: Pick<HttpDeviceRecord, 'id' | 'name' | 'definition'>,
  health: DeviceHealth = UNKNOWN,
): DeviceDescription =>
  deviceOf(
    { id, name },
    definition,
    {
      states: definition.states.map((state) => stateOf(state, true)),
      events: [],
      actions: definition.actions.map((action) =>
        actionOf(action, definition.type, { confirms: action.waitForAnswer, queued: false }),
      ),
    },
    health,
  );

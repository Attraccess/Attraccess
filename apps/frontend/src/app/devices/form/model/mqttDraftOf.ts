import { MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import { draftActionOf, draftStateOf, keyedOf } from './draftItems';
import type { MqttDeviceDraft } from './mqttDraft';

interface MqttDraftOrigin {
  name: string;
  /** The definition as the API, a template or the search gave it. */
  definition: unknown;
  /** Flows may use it already, so its keys stay. */
  isSaved: boolean;
}

/** Fills the form of an MQTT device from a stored device or a template. */
export function mqttDraftOf({ name, definition: given, isSaved }: MqttDraftOrigin): MqttDeviceDraft {
  const definition = MqttDeviceDefinitionSchema.parse(given);
  return {
    name,
    type: definition.type,
    model: definition.model ?? '',
    discoveryId: definition.discoveryId,
    serverId: definition.serverId,
    availability: definition.availability && { ...definition.availability, path: definition.availability.path ?? '' },
    states: definition.states.map((item) => draftStateOf(item, { ...item.source }, isSaved)),
    events: definition.events.map((item) => ({
      ...item,
      ...keyedOf(item, isSaved),
      match: item.match && { value: item.match.value, path: item.match.path ?? '' },
    })),
    actions: definition.actions.map((item) => draftActionOf(item, { ...item.request }, isSaved)),
  };
}

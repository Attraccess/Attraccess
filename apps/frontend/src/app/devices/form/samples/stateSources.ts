import type { MqttDraftState } from '../model/mqttDraft';
import type { SuggestionSource } from './suggestions';

// What the fields of a state of an MQTT device suggest from. A state of an HTTP device hears no messages, so its fields
// stay plain.

/** The paths into the messages on the state's topic. */
export const statePathSource = ({ source }: MqttDraftState): SuggestionSource => ({
  kind: 'paths',
  topic: source.topic,
});

/** The values at the state's path of the messages on its topic. */
export const stateValueSource = ({ source, path }: MqttDraftState): SuggestionSource => ({
  kind: 'values',
  topic: source.topic,
  path,
});

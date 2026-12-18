import type { DraftMqttRequest, DraftMqttSource } from '../model/mqttDraft';
import { newMqttRequest, newMqttSource, rewrittenMqttRequest } from '../model/mqttItems';
import { statePathSource, stateValueSource } from '../samples/stateSources';
import type { ActionParts, StateParts } from './itemParts';
import { MqttActionRequestFields } from './MqttActionRequestFields';
import { MqttSendFields } from './MqttSendFields';
import { MqttStateMoreFields } from './MqttStateMoreFields';
import { MqttStateSourceFields } from './MqttStateSourceFields';

/** States of an MQTT device come from its topics; their fields suggest from what the server sent. */
export const MQTT_STATE_PARTS: StateParts<DraftMqttSource> = {
  newSource: newMqttSource,
  SourceFields: MqttStateSourceFields,
  MoreFields: MqttStateMoreFields,
  morePaths: ['source.staleAfterMinutes', 'source.qos'],
  pathSource: statePathSource,
  valueSource: stateValueSource,
  waitsForMessage: true,
};

/** Actions of an MQTT device publish a message, and may wait for an answer. */
export const MQTT_ACTION_PARTS: ActionParts<DraftMqttRequest> = {
  newRequest: newMqttRequest,
  RequestFields: MqttActionRequestFields,
  MoreFields: MqttSendFields,
  morePaths: ['request.qos', 'request.retain', 'request.reply'],
  rewritten: rewrittenMqttRequest,
  inputsIntro: 'actions.inputsIntroMqtt',
};

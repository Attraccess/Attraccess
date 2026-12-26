// Every reason code this plugin hands to the app. Each needs a text in both languages in
// `libs/application-models/src/lib/device-reason-text.ts`; `acceptance/reason-texts.spec.ts` checks that.
export const REASONS = [
  'argument_invalid',
  'argument_missing',
  'bridge_offline',
  'broker_unreachable',
  'device_offline',
  'device_unreachable',
  'disabled_in_zigbee2mqtt',
  'interview_failed',
  'json_disabled',
  'message_not_an_object',
  'message_not_json',
  'name_not_usable_in_a_topic',
  'not_reported',
  'provider_unavailable',
  'timeout',
  'unknown_action',
  'unknown_device',
] as const;

export type Reason = (typeof REASONS)[number];

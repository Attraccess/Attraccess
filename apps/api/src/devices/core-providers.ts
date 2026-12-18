import { HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';

/** What flow nodes store as the provider of Companion PCs. */
export const COMPANION_PROVIDER = 'companion';

/**
 * What flow nodes of nightly builds stored as the provider of the combined HTTP and MQTT devices before they became
 * two kinds. Nodes the conversion could not resolve may still say so; no plugin may answer for them.
 */
const RETIRED_CUSTOM_PROVIDER = 'custom';

/** The providers of Attraccess itself. No plugin may offer devices under these keys, whoever registers first. */
export const CORE_PROVIDERS: readonly string[] = [
  HTTP_DEVICE_PROVIDER,
  MQTT_DEVICE_PROVIDER,
  COMPANION_PROVIDER,
  RETIRED_CUSTOM_PROVIDER,
];

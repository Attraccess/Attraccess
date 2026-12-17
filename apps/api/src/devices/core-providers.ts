import { HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';

/** What flow nodes store as the provider of Companion PCs. */
export const COMPANION_PROVIDER = 'companion';

/** The providers of Attraccess itself. No plugin may offer devices under these keys, whoever registers first. */
export const CORE_PROVIDERS: readonly string[] = [HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER, COMPANION_PROVIDER];

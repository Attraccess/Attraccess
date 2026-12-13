import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';

/** What flow nodes store as the provider of Companion PCs. */
export const COMPANION_PROVIDER = 'companion';

/** The providers of Attraccess itself. No plugin may offer devices under these keys, whoever registers first. */
export const CORE_PROVIDERS: readonly string[] = [CUSTOM_DEVICE_PROVIDER, COMPANION_PROVIDER];

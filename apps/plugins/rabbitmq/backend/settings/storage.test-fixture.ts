import { createInMemoryPluginStorage } from '@attraccess/plugins-backend-sdk';
import { rabbitmqStorage } from './storage';

/** A context's `storage` for a spec: the plugin's tables in memory. */
export function memoryStorage() {
  return createInMemoryPluginStorage(rabbitmqStorage);
}

import { Environment, Filesystem, MemoryBlobStorageDriver, StorageService } from '@matter/main';
import { NodeJsEnvironment } from '@matter/nodejs';
import type { MatterStorageBackend } from './backend';
import { PluginStorageDriver } from './driver';

const DRIVER_ID = 'attraccess';

/**
 * A matter.js environment that keeps everything in `backend`. It has no filesystem service, so matter.js cannot write
 * anything to disk; blobs (firmware images, unused today) stay in memory.
 */
export function matterEnvironment(backend: MatterStorageBackend): Environment {
  const environment = NodeJsEnvironment();
  environment.delete(Filesystem);
  environment.vars.set('runtime.signals', false);
  environment.vars.set('runtime.unhandlederrors', false);
  const storage = new StorageService(environment);
  storage.registerDriver({
    id: DRIVER_ID,
    create: (namespace: { namespace: string }) => {
      const driver = new PluginStorageDriver(backend, namespace.namespace);
      driver.initialize();
      return driver;
    },
  } as never);
  storage.registerBlobDriver({
    id: DRIVER_ID,
    create: () => new MemoryBlobStorageDriver(),
  } as never);
  storage.defaultDriver = DRIVER_ID;
  storage.defaultBlobDriver = DRIVER_ID;
  environment.set(StorageService, storage);
  return environment;
}

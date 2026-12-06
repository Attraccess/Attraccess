// The controller fabric (`/api/matter/fabric`): its status and its creation. Types mirror backend/fabric.
import { matterRequest } from '../matterApi';

/**
 * `owned_elsewhere`: another Attraccess instance holds the sidecar's storage. `insecure_transport`: plain HTTP to
 * another machine. `detached` and `attaching`: Matter is paused. `failed`: Matter could not start from the storage.
 */
export type StorageState = 'detached' | 'attaching' | 'attached' | 'owned_elsewhere' | 'insecure_transport' | 'failed';

export interface FabricStatus {
  connected: boolean;
  storage: StorageState;
  fabric: {
    state: 'uninitialized' | 'initialized' | 'unknown';
    fabricId: string | null;
    rootCertFingerprint: string | null;
  };
  canCreateFabric: boolean;
}

export const getFabricStatus = () => matterRequest<FabricStatus>('GET', '/fabric');
export const createFabric = (label?: string) =>
  matterRequest<FabricStatus>('POST', '/fabric/create', label ? { label } : {});

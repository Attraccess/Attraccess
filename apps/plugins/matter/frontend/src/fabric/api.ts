// The controller fabric (`/api/matter/fabric`): its status and its creation. Types are shared with backend/fabric.
import type { FabricStatus } from '../../../shared/fabric';
import { matterRequest } from '../matterApi';

export type { FabricStatus, StorageState } from '../../../shared/fabric';

export const getFabricStatus = (signal?: AbortSignal) =>
  matterRequest<FabricStatus>('GET', '/fabric', undefined, { signal });
export const createFabric = (label?: string) =>
  matterRequest<FabricStatus>('POST', '/fabric/create', label ? { label } : {});

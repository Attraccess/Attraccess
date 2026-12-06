import type { StorageState } from './api';

/** The colour of a storage state: only `attached` runs Matter; `detached` and `attaching` pause it for now. */
export const STORAGE_LEVEL = {
  attached: 'ok',
  attaching: 'warning',
  detached: 'warning',
  owned_elsewhere: 'danger',
  insecure_transport: 'danger',
  failed: 'danger',
} as const satisfies Record<StorageState, 'ok' | 'warning' | 'danger'>;

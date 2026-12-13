import type { AdminPasswordState, ShellyDeviceRow } from './storage';

/** Columns of a device record to write. */
export type DeviceFields = Partial<Omit<ShellyDeviceRow, 'id' | 'createdAt' | 'updatedAt'>>;

/** The state the API reports: only a stored, not rejected ciphertext counts as `stored`. */
export function adminPasswordStateOf(row: ShellyDeviceRow): AdminPasswordState {
  if (row.adminPasswordStatus === 'rejected') return 'rejected';
  return row.adminPasswordEncrypted && row.adminPasswordStatus === 'stored' ? 'stored' : 'missing';
}

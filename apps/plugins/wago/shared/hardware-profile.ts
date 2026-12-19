/** Versioned, installer-owned hardware contracts. Legacy releases retain digital-only access. */
export const CC100_DIGITAL_PROFILE_ID = 'cc100-751-9301-fw31-digital-v1';
export const CC100_MODBUS_PROFILE_ID = 'cc100-751-9301-fw31-digital-rtu-v1';
export const CC100_SERIAL_PATH = '/dev/serial';
export const CC100_SERIAL_HOST_PATH = '/dev/ttySTM1';
/**
 * WAGO's own links to the RS-485 port the runtime drives. FW links `/dev/serial` to ttySTM1 on the 751-9301, 751-9401
 * and 751-9403; on the 751-9402 (two RS-485 ports) it links `/dev/serial` to ttySTM2 and names ttySTM1 the CC100
 * RS-485 port through `/dev/ttyRUNTIME0` (`/etc/init.d/link_devices`).
 */
export const CC100_SERIAL_HOST_LINKS = ['/dev/serial', '/dev/ttyRUNTIME0'] as const;
export type Cc100HardwareProfile = typeof CC100_DIGITAL_PROFILE_ID | typeof CC100_MODBUS_PROFILE_ID;

export function isCc100HardwareProfile(value: unknown): value is Cc100HardwareProfile {
  return value === CC100_DIGITAL_PROFILE_ID || value === CC100_MODBUS_PROFILE_ID;
}

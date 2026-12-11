import type { CommissioningSessionView } from './api';

/**
 * The code of a network attempt that may continue over Bluetooth (CommissioningFlow), memory only. `chosen` is set when
 * the person asked for Bluetooth while the device was being searched for on the network: the network attempt is
 * cancelled, and its cancelled outcome then continues over Bluetooth too.
 */
export interface BluetoothFallback {
  code: string;
  chosen: boolean;
}

/**
 * Whether an ended network attempt continues over Bluetooth: it failed without finding the device, or it was cancelled
 * because the person chose Bluetooth. A Bluetooth session never falls back, and any other outcome drops the code.
 */
export function continuesOverBluetooth(
  session: Pick<CommissioningSessionView, 'state' | 'failure' | 'bluetooth'> | null,
  fallback: BluetoothFallback | null,
): boolean {
  if (!session || !fallback || session.state !== 'failed' || session.bluetooth) return false;
  const code = session.failure?.code;
  return code === 'device_not_found' || (fallback.chosen && code === 'cancelled');
}

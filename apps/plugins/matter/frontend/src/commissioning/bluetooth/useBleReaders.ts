import { useEffect, useState } from 'react';
import { listBleReaders, type BleReaderView } from './bluetoothApi';

/**
 * Whether the host offers Bluetooth commissioning and which readers are open for plugins (CommissioningFlow and
 * BluetoothStep). A failed or refused read counts as "no Bluetooth": the flow then commissions on the network only.
 */
export function useBleReaders(enabled: boolean): { available: boolean; readers: BleReaderView[]; loading: boolean } {
  const [state, setState] = useState({ available: false, readers: [] as BleReaderView[], loading: enabled });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    listBleReaders()
      .then(
        (answer) => !cancelled && setState({ available: answer.available, readers: answer.readers, loading: false }),
      )
      .catch(() => !cancelled && setState({ available: false, readers: [], loading: false }));
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return state;
}

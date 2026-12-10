import { useMatterResource } from '../../useMatterResource';
import { listBleReaders, type BleReaderView } from './bluetoothApi';

/**
 * Whether the host offers Bluetooth commissioning and which readers are open for plugins (CommissioningFlow and
 * BluetoothStep). A failed or refused read counts as "no Bluetooth": the flow then commissions on the network only.
 */
export function useBleReaders(enabled: boolean): { available: boolean; readers: BleReaderView[]; loading: boolean } {
  const { data, loading } = useMatterResource(listBleReaders, enabled);
  return { available: data?.available ?? false, readers: data?.readers ?? [], loading };
}

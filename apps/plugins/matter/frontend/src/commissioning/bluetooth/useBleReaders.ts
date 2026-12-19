import { queryKeys } from '../../queryKeys';
import { useMatterQuery } from '../../useMatterQuery';
import { listBleReaders, type BleReaderView } from './bluetoothApi';

/**
 * Whether the host offers Bluetooth commissioning and which readers are open for plugins (CommissioningFlow and
 * BluetoothStep). A failed or refused request counts as "no Bluetooth": the flow then commissions on the network only.
 * A host that offers Bluetooth but could not list its readers answers with `readersError` (the cause's code) and no
 * readers: Bluetooth stays available through this browser, and the reader picker shows the cause.
 */
export function useBleReaders(enabled: boolean): {
  available: boolean;
  readers: BleReaderView[];
  readersError: string | null;
  loading: boolean;
} {
  const answer = useMatterQuery({
    queryKey: queryKeys.bleReaders(),
    queryFn: () => listBleReaders(),
    enabled,
  });
  // The last read failed: an earlier answer (still cached) does not count.
  const data = answer.error === null ? answer.data : null;
  return {
    available: data?.available ?? false,
    readers: data?.readers ?? [],
    readersError: data?.readersError ?? null,
    loading: answer.loading,
  };
}

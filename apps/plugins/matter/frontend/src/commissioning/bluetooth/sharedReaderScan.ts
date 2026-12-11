// One scan per reader at a time from this page (ReaderDevicePicker). A reader holds one Bluetooth job: a second scan
// request while the first runs is answered "busy". The picker scans when it mounts, so mounting it again while its
// scan runs (switching to this browser and back, or React's StrictMode, which mounts twice in development) would show
// that "busy" instead of the devices. It gets the running scan's result instead.
import { scanBleReader, type ReaderScanDevice } from './bluetoothApi';

const running = new Map<number, Promise<{ devices: ReaderScanDevice[] }>>();

/** Scans `readerId`, or joins its scan already running from this page. */
export function scanReaderShared(readerId: number): Promise<{ devices: ReaderScanDevice[] }> {
  const current = running.get(readerId);
  if (current) return current;
  const scan = scanBleReader(readerId).finally(() => running.delete(readerId));
  running.set(readerId, scan);
  return scan;
}

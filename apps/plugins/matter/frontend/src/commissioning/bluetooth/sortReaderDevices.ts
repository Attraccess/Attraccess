import type { ReaderScanDevice } from './bluetoothApi';

/** Strongest signal first, unknown last; equal signals by name, then address. */
export function sortReaderDevices(devices: readonly ReaderScanDevice[]): ReaderScanDevice[] {
  return [...devices].sort(
    (a, b) =>
      (b.rssi ?? Number.NEGATIVE_INFINITY) - (a.rssi ?? Number.NEGATIVE_INFINITY) ||
      (a.name ?? a.address).localeCompare(b.name ?? b.address) ||
      a.address.localeCompare(b.address),
  );
}

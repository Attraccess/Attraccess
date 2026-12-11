// Whether anything can carry Bluetooth commissioning on this page: this browser (Web Bluetooth) or an Attractap
// reader open for plugins. CommissioningFlow asks it before it offers Bluetooth, BluetoothStep to explain a dead end.
import type { BleReaderView } from './bluetoothApi';
import { webBluetoothSupport, type WebBluetoothSupport } from './webBluetooth';

/** What this browser offers for Web Bluetooth, read from the window it runs in. */
export const browserBluetoothSupport = (): WebBluetoothSupport =>
  webBluetoothSupport({ isSecureContext: window.isSecureContext, navigator });

/** This browser can carry the link: Chromium, or another browser with Web Bluetooth on a best-effort basis. */
export const browserCarrierUsable = (support: WebBluetoothSupport): boolean =>
  support === 'supported' || support === 'best_effort';

/** At least one carrier can reach a device: this browser, or a reader that is available now. */
export const bluetoothCarrierUsable = (support: WebBluetoothSupport, readers: readonly BleReaderView[]): boolean =>
  browserCarrierUsable(support) || readers.some((reader) => reader.available);

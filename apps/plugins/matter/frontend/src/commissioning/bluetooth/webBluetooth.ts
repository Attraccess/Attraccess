import { bluetoothOf, type MatterAdvertisementEvent, type MatterBluetoothDevice } from './webBluetoothTypes';
import {
  MATTER_SERVICE,
  MATTER_SERVICE_UUID,
  parseMatterServiceData,
  type MatterAdvertisement,
} from './matterServiceData';

/**
 * Whether this browser can carry the Bluetooth link. `supported`: Chromium with Web Bluetooth (the official path).
 * `best_effort`: another browser that has `navigator.bluetooth` (Bluefy on iOS), not supported. `insecure`: the page
 * is not a secure context. `unavailable`: no Web Bluetooth at all; an Attractap reader can carry the link instead.
 */
export type WebBluetoothSupport = 'supported' | 'best_effort' | 'insecure' | 'unavailable';

export function webBluetoothSupport(scope: { isSecureContext: boolean; navigator: Navigator }): WebBluetoothSupport {
  if (!scope.isSecureContext) return 'insecure';
  if (!bluetoothOf(scope.navigator)) return 'unavailable';
  const brands = (scope.navigator as Navigator & { userAgentData?: { brands?: Array<{ brand: string }> } })
    .userAgentData?.brands;
  return brands?.some(({ brand }) => brand === 'Chromium') ? 'supported' : 'best_effort';
}

/**
 * Opens the browser's device chooser for Matter commissionable devices. The filter asks for FFF6 service data, which
 * is how Matter devices advertise; browsers without service data filters get the FFF6 service filter. Must run in
 * the handler of a click. Rejects with a `NotFoundError` DOMException when the person closes the chooser.
 */
export async function chooseMatterDevice(navigatorRef: Navigator = navigator): Promise<MatterBluetoothDevice> {
  const bluetooth = bluetoothOf(navigatorRef);
  if (!bluetooth) throw new DOMException('Web Bluetooth is not available', 'NotSupportedError');
  try {
    return await bluetooth.requestDevice({
      filters: [{ serviceData: [{ service: MATTER_SERVICE }] }],
      optionalServices: [MATTER_SERVICE],
    });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return bluetooth.requestDevice({ filters: [{ services: [MATTER_SERVICE] }], optionalServices: [MATTER_SERVICE] });
  }
}

/**
 * The chosen device's Matter advertisement, where the browser can watch advertisements of a chosen device; null when
 * it cannot or nothing arrives in time. Used to name the wrong device before any pairing starts.
 */
export async function readMatterAdvertisement(
  device: MatterBluetoothDevice,
  timeoutMs = 3_000,
): Promise<MatterAdvertisement | null> {
  if (typeof device.watchAdvertisements !== 'function') return null;
  const abort = new AbortController();
  try {
    return await new Promise<MatterAdvertisement | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      device.addEventListener(
        'advertisementreceived',
        (event) => {
          const data = (event as MatterAdvertisementEvent).serviceData?.get(MATTER_SERVICE_UUID);
          const parsed = parseMatterServiceData(data);
          if (!parsed) return;
          clearTimeout(timer);
          resolve(parsed);
        },
        { signal: abort.signal },
      );
      device.watchAdvertisements?.({ signal: abort.signal }).catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
    });
  } finally {
    abort.abort();
  }
}

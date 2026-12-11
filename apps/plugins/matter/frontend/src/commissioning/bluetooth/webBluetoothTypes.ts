// The slice of Web Bluetooth the commissioning uses. TypeScript's DOM library has no Web Bluetooth types and
// `@types/web-bluetooth` is not a dependency; these follow the specification.

export type BluetoothServiceUuid = number | string;

export interface MatterBluetoothDevice extends EventTarget {
  readonly id: string;
  readonly name?: string;
  readonly gatt?: MatterGattServer;
  /** Chromium behind a flag, and some other browsers: advertisements of an already chosen device. */
  watchAdvertisements?: (options?: { signal?: AbortSignal }) => Promise<void>;
}

export interface MatterGattServer {
  readonly connected: boolean;
  connect(): Promise<MatterGattServer>;
  disconnect(): void;
  getPrimaryService(service: BluetoothServiceUuid): Promise<MatterGattService>;
}

export interface MatterGattService {
  getCharacteristic(characteristic: BluetoothServiceUuid): Promise<MatterGattCharacteristic>;
}

export interface MatterGattCharacteristic extends EventTarget {
  readonly value?: DataView;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  readValue(): Promise<DataView>;
  startNotifications(): Promise<MatterGattCharacteristic>;
  stopNotifications(): Promise<MatterGattCharacteristic>;
}

export interface MatterBluetooth {
  requestDevice(options: {
    filters?: Array<{ services?: BluetoothServiceUuid[]; serviceData?: Array<{ service: BluetoothServiceUuid }> }>;
    optionalServices?: BluetoothServiceUuid[];
  }): Promise<MatterBluetoothDevice>;
}

/** An advertisement event of `watchAdvertisements`. */
export interface MatterAdvertisementEvent extends Event {
  readonly serviceData?: Map<string, DataView>;
}

export const bluetoothOf = (target: Navigator): MatterBluetooth | undefined =>
  (target as Navigator & { bluetooth?: MatterBluetooth }).bluetooth;

// The Wi-Fi name last used on this page, so the next device is prefilled (WifiFields via BluetoothStep). Module memory
// only: never browser storage, gone on reload. The password is never kept.
let lastWifiName = '';

export const rememberedWifiName = (): string => lastWifiName;
export const rememberWifiName = (name: string): void => {
  lastWifiName = name;
};

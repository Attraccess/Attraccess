// The Wi-Fi name last used for a device, so the next one is prefilled (WifiFields via BluetoothStep). Module memory
// only: never browser storage. It is forgotten when the commissioning page is left (CommissioningFlow), so it neither
// outlives the page nor reaches the next person signing in on this tab. The password is never kept.
let lastWifiName = '';

export const rememberedWifiName = (): string => lastWifiName;
export const rememberWifiName = (name: string): void => {
  lastWifiName = name;
};
export const forgetWifiName = (): void => {
  lastWifiName = '';
};

// How common properties of Zigbee2MQTT are called. Every other one keeps the device's own label in both languages.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';

export const text = (en: string, de: string): DeviceText => ({ en, de });
export const same = (label: string): DeviceText => ({ en: label, de: label });

const NAMES: Record<string, DeviceText> = {
  state: text('State', 'Zustand'),
  on: text('State', 'Zustand'),
  power: text('Power', 'Leistung'),
  energy: text('Energy counter', 'Energiezähler'),
  produced_energy: text('Produced energy counter', 'Zähler der erzeugten Energie'),
  voltage: text('Voltage', 'Spannung'),
  current: text('Current', 'Strom'),
  temperature: text('Temperature', 'Temperatur'),
  device_temperature: text('Device temperature', 'Gerätetemperatur'),
  local_temperature: text('Measured temperature', 'Gemessene Temperatur'),
  current_heating_setpoint: text('Heating setpoint', 'Heiz-Solltemperatur'),
  occupied_heating_setpoint: text('Heating setpoint', 'Heiz-Solltemperatur'),
  occupied_cooling_setpoint: text('Cooling setpoint', 'Kühl-Solltemperatur'),
  system_mode: text('Mode', 'Betriebsart'),
  running_state: text('Running state', 'Betriebszustand'),
  humidity: text('Humidity', 'Luftfeuchtigkeit'),
  pressure: text('Pressure', 'Luftdruck'),
  illuminance: text('Illuminance', 'Beleuchtungsstärke'),
  battery: text('Battery', 'Batterie'),
  battery_low: text('Battery low', 'Batterie schwach'),
  contact: text('Contact', 'Kontakt'),
  occupancy: text('Occupancy', 'Belegung'),
  presence: text('Presence', 'Anwesenheit'),
  water_leak: text('Water leak', 'Wasserleck'),
  smoke: text('Smoke', 'Rauch'),
  vibration: text('Vibration', 'Erschütterung'),
  tamper: text('Tamper', 'Manipulation'),
  brightness: text('Brightness', 'Helligkeit'),
  color_temp: text('Color temperature', 'Farbtemperatur'),
  color: text('Color', 'Farbe'),
  position: text('Position (0 % closed, 100 % open)', 'Position (0 % geschlossen, 100 % offen)'),
  tilt: text('Tilt', 'Neigung'),
  locked: text('Lock', 'Schloss'),
  lock_state: text('Lock state', 'Schlosszustand'),
  fan_mode: text('Fan mode', 'Lüfterstufe'),
  linkquality: text('Signal quality', 'Signalqualität'),
  action: text('Button or gesture', 'Taste oder Geste'),
  wifi_status: text('Wi-Fi status', 'WLAN-Status'),
  ip_address: text('IP address', 'IP-Adresse'),
  fan_state: text('Fan', 'Lüfter'),
  window_detection: text('Window detection', 'Fenstererkennung'),
  valve_detection: text('Valve detection', 'Ventilerkennung'),
  away_mode: text('Away mode', 'Abwesenheitsmodus'),
  auto_lock: text('Automatic lock', 'Automatische Verriegelung'),
  ac_frequency: text('AC frequency', 'Netzfrequenz'),
  dhcp_enabled: text('DHCP', 'DHCP'),
  switch_type: text('Switch type', 'Schaltertyp'),
  identify: text('Identify', 'Identifizieren'),
};

const OFF = text('Off', 'Aus');
const AUTO = text('Automatic', 'Automatik');
const HEATING = text('Heating', 'Heizen');
const COOLING = text('Cooling', 'Kühlen');
const FAN = text('Fan only', 'Nur Lüfter');

/** Common values of enums; any other one is shown as the device writes it. */
const VALUE_NAMES: Record<string, Record<string, DeviceText>> = {
  // Of a cover: Zigbee2MQTT reports the end it is at or moves to with the word of the command.
  state: { OPEN: text('Open', 'Offen'), CLOSE: text('Closed', 'Geschlossen'), STOP: text('Stopped', 'Angehalten') },
  lock_state: {
    locked: text('Locked', 'Verriegelt'),
    unlocked: text('Unlocked', 'Entriegelt'),
    not_fully_locked: text('Not fully locked', 'Nicht vollständig verriegelt'),
  },
  system_mode: {
    off: OFF,
    auto: AUTO,
    heat: HEATING,
    cool: COOLING,
    fan_only: FAN,
    dry: text('Drying', 'Entfeuchten'),
    emergency_heating: text('Emergency heating', 'Notheizung'),
    sleep: text('Sleep', 'Schlafmodus'),
  },
  running_state: { idle: text('Idle', 'Leerlauf'), heat: HEATING, cool: COOLING, fan_only: FAN },
  fan_mode: {
    off: OFF,
    on: text('On', 'Ein'),
    auto: AUTO,
    low: text('Low', 'Niedrig'),
    medium: text('Medium', 'Mittel'),
    high: text('High', 'Hoch'),
  },
};

/** The keys come from devices: `constructor` is none of ours. */
const own = <T>(names: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(names, key) ? names[key] : undefined;

export const valueName = (key: string, value: string): DeviceText =>
  own(own(VALUE_NAMES, key) ?? {}, value) ?? same(value);

export const nameOf = (key: string, label: string): DeviceText => own(NAMES, key) ?? same(label);

/** `boost_heating` as `Boost heating`, for a property whose label does not tell it from others. */
export const humanized = (property: string): string => {
  const words = property.replace(/_+/g, ' ').trim() || property;
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const ON_OFF = [
  { value: 'true', name: text('On', 'Ein') },
  { value: 'false', name: text('Off', 'Aus') },
];
const YES_NO = [
  { value: 'true', name: text('Yes', 'Ja') },
  { value: 'false', name: text('No', 'Nein') },
];
const BOOLEAN_NAMES: Record<string, { value: string; name: DeviceText }[]> = {
  // Zigbee2MQTT's `value_on` of a contact is the raw `false`: true here means the contact is open.
  contact: [
    { value: 'true', name: text('Open', 'Offen') },
    { value: 'false', name: text('Closed', 'Geschlossen') },
  ],
  locked: [
    { value: 'true', name: text('Locked', 'Verriegelt') },
    { value: 'false', name: text('Unlocked', 'Entriegelt') },
  ],
  on: ON_OFF,
};
export const booleanOptions = (key: string) => own(BOOLEAN_NAMES, key) ?? YES_NO;

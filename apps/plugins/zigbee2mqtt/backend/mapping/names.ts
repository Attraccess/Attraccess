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
  locked: text('Locked', 'Verriegelt'),
  lock_state: text('Lock state', 'Schlosszustand'),
  fan_mode: text('Fan mode', 'Lüfterstufe'),
  linkquality: text('Signal quality', 'Signalqualität'),
  action: text('Button or gesture', 'Taste oder Geste'),
};

export const nameOf = (key: string, label: string): DeviceText => NAMES[key] ?? same(label);

export const ON_OFF = [
  { value: 'true', name: text('On', 'Ein') },
  { value: 'false', name: text('Off', 'Aus') },
];
export const YES_NO = [
  { value: 'true', name: text('Yes', 'Ja') },
  { value: 'false', name: text('No', 'Nein') },
];
const BOOLEAN_NAMES: Record<string, { value: string; name: DeviceText }[]> = {
  contact: [
    { value: 'true', name: text('Closed', 'Geschlossen') },
    { value: 'false', name: text('Open', 'Offen') },
  ],
  locked: [
    { value: 'true', name: text('Locked', 'Verriegelt') },
    { value: 'false', name: text('Unlocked', 'Entriegelt') },
  ],
  on: ON_OFF,
};
export const booleanOptions = (key: string) => BOOLEAN_NAMES[key] ?? YES_NO;

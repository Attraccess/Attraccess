import { EXPOSES } from '../testing/devices.fixture';
import { mapExposes } from './map-exposes';
import { holdsSecret } from './secrets';

const expose = (name: string, more: Record<string, unknown> = {}) => ({ type: 'text', name, property: name, ...more });

it.each([
  ...['action_code', 'admin_code', 'last_added_user_code', 'pairing_code', 'access code', 'pincode', 'pin', 'door_pin'],
  ...['pin_code', 'last_successful_pincode_save', 'pwd', 'pass', 'wifi_pass', 'passphrase', 'wpa', 'wpa2', 'wpaKey'],
  ...['wifi_key', 'encryption_key', 'encryptionKey', 'network_key', 'ssid', 'Wi-Fi Key', 'rfid_code', 'token'],
])('hides "%s"', (name) => {
  expect(holdsSecret(expose(name))).toBe(true);
  expect(holdsSecret(expose('value', { label: name }))).toBe(true);
  expect(holdsSecret(expose('settings', { features: [expose('group', { features: [expose(name)] })] }))).toBe(true);
});

it.each([
  ...['learned_ir_code', 'ir_code_to_send', 'fault_code', 'error_code', 'status_code', 'keypad_lockout', 'key_1'],
  ...['min_pin_length', 'max_pin_length', 'num_pin_users_supported', 'pass_through', 'bypass', 'compass', 'spinning'],
  ...['network_indicator', 'net_mask', 'wifi_status', 'ip_address', 'key_lock', 'action', 'action_user'],
])('shows "%s"', (name) => {
  expect(holdsSecret(expose(name))).toBe(false);
});

it('hides what is nested deeper than anybody looks', () => {
  let nested: Record<string, unknown> = expose('level');
  for (let depth = 0; depth < 10_000; depth += 1) nested = expose('level', { features: [nested] });
  expect(holdsSecret(nested)).toBe(true);
});

it('keeps the network settings and access codes of real devices to itself', () => {
  for (const kind of ['S4SW-001P8EU', 'S4SW-002P16EU-SWITCH', 'S4SW-002P16EU-COVER', 'lock'] as const) {
    expect(JSON.stringify(mapExposes(EXPOSES[kind]))).not.toMatch(/ssid|password|wifi_config|gateway|pin_code/i);
  }
});

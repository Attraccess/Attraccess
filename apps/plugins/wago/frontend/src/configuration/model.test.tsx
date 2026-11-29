import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModbusConnection, ModbusDevice } from '../../../modbus/model';
import type { WagoConfigurationSnapshot } from '../api/client';
import { useWagoTranslations } from '../i18n';
import { changeLabel, emptyConfiguration, fieldLabel, readableChangeValue, words, type Channel } from './model';

type RtuConnection = Extract<ModbusConnection, { transport: 'rtu' }>;
type TcpConnection = Extract<ModbusConnection, { transport: 'tcp' }>;

const rtu: Required<RtuConnection> = {
  id: 'bus',
  transport: 'rtu',
  path: '/dev/serial',
  baudRate: 9600,
  parity: 'even',
  stopBits: 1,
  timeoutMs: 1000,
  reconnectMs: 5000,
  queueLimit: 16,
};
const tcp: Required<TcpConnection> = {
  id: 'network',
  transport: 'tcp',
  host: '192.0.2.10',
  port: 502,
  timeoutMs: 1000,
  reconnectMs: 5000,
  queueLimit: 16,
};
const device: Required<ModbusDevice> = {
  id: 'meter',
  name: 'Main meter',
  connectionId: 'bus',
  unitId: 1,
  profileId: 'custom-meter',
  profileVersion: 1,
  pollIntervalMs: 1000,
};
const channel: Channel = {
  id: 'door',
  physicalPointId: 'relay',
  profile: 'generic-digital-output',
  capabilities: ['output'],
  disconnectPolicy: { mode: 'watchdog', timeoutMs: 5000 },
  guard: { channelId: 'enable', when: 'on' },
};
const snapshot: WagoConfigurationSnapshot = {
  ...emptyConfiguration,
  logicalChannels: [channel],
  modbus: { connections: [rtu, tcp], devices: [device], profiles: [] },
};

beforeEach(() => {
  vi.stubGlobal('localStorage', { setItem: vi.fn() });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
  vi.unstubAllGlobals();
});

function translations(language: 'en' | 'de') {
  const { result } = renderHook(() => useWagoTranslations());
  act(() => useTranslationState.setState({ language }));
  return (path: string, value: unknown) => readableChangeValue(path, value, snapshot, {}, result.current.t);
}

describe.each([
  {
    language: 'en' as const,
    disconnect: 'On disconnect',
    channel: 'On disconnect: Off after watchdog timeout; Watchdog timeout: 5000',
    policy: 'Off after watchdog timeout; Watchdog timeout: 5000',
    baudRate: 'Baud rate: 9600',
    profileVersion: 'Profile version: 1',
    modbus: 'Modbus',
    connections: 'Connections',
    modbusDevice: 'Modbus: Modbus device: Main meter',
    guard: 'Guard: Guard input: enable; Guard condition: On',
  },
  {
    language: 'de' as const,
    disconnect: 'Bei Verbindungsabbruch',
    channel: 'Bei Verbindungsabbruch: Aus nach Watchdog-Zeitüberschreitung; Watchdog-Zeitüberschreitung: 5000',
    policy: 'Aus nach Watchdog-Zeitüberschreitung; Watchdog-Zeitüberschreitung: 5000',
    baudRate: 'Baudrate: 9600',
    profileVersion: 'Profilversion: 1',
    modbus: 'Modbus',
    connections: 'Verbindungen',
    modbusDevice: 'Modbus: Modbus-Gerät: Main meter',
    guard: 'Freigabe: Freigabeeingang: enable; Freigabebedingung: Ein',
  },
])('readable configuration values in $language', (expected) => {
  it('labels a nested value once when it shares its parent label', () => {
    const render = translations(expected.language);
    const added = render('$.logicalChannels[id:door]', channel);
    expect(added).toContain(expected.channel);
    expect(added).not.toContain(`${expected.disconnect}: ${expected.disconnect}`);
    expect(added).toContain(expected.guard);
    expect(added).not.toMatch(/(?:^|; )([^:;]+): \1:/);
    expect(render('$.logicalChannels[0].disconnectPolicy', channel.disconnectPolicy)).toBe(expected.policy);
  });

  it('keeps the field label on a change row of the nested value', () => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.setState({ language: expected.language }));
    const label = changeLabel(
      { path: '$.logicalChannels[0].disconnectPolicy.mode', previous: 'hold', current: 'watchdog' },
      snapshot,
      snapshot,
      { door: 'Door lock' },
      result.current.t,
    );
    expect(label).toBe(`Door lock · ${expected.disconnect}`);
  });

  it("labels the Modbus section and a physical point's Modbus source", () => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.setState({ language: expected.language }));
    const label = changeLabel(
      { path: '$.modbus', previous: snapshot.modbus, current: undefined },
      snapshot,
      snapshot,
      {},
      result.current.t,
    );
    expect(label).toBe(expected.modbus);
    expect(
      changeLabel(
        { path: '$.modbus.connections', previous: [], current: [] },
        snapshot,
        snapshot,
        {},
        result.current.t,
      ),
    ).toBe(expected.connections);
    const render = translations(expected.language);
    const point = { id: 'reading', hardwareProfile: 'modbus', channel: 0, modbus: { deviceId: 'meter' } };
    expect(render('$.physicalPoints[id:reading]', point)).toContain(expected.modbusDevice);
  });

  it('keeps the full location of a rejection path outside the configuration sections', () => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.setState({ language: expected.language }));
    const path = 'snapshot.logicalChannels[1].physicalPointId';
    expect(
      changeLabel({ path, previous: undefined, current: undefined }, snapshot, snapshot, {}, result.current.t),
    ).toBe(words(path));
  });

  it('labels the RTU baud rate and device profile version', () => {
    const render = translations(expected.language);
    expect(render('$.modbus.connections[0]', rtu)).toContain(expected.baudRate);
    expect(render('$.modbus.devices[0]', device)).toContain(expected.profileVersion);
  });

  it('labels every Modbus connection and device field without the words() fallback', () => {
    const { result } = renderHook(() => useWagoTranslations());
    act(() => useTranslationState.setState({ language: expected.language }));
    // `id` is rendered with the fields.name label by readableObject.
    const keys = new Set([...Object.keys(rtu), ...Object.keys(tcp), ...Object.keys(device)].filter((k) => k !== 'id'));
    for (const key of keys) {
      const label = fieldLabel(key, result.current.t);
      expect(label, key).toBeTruthy();
      expect(label, key).not.toBe(words(key));
      expect(label, key).not.toMatch(/^(fields|modbus)\./);
    }
  });
});

import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModbusConnection, ModbusDevice } from '../../../modbus/model';
import type { WagoConfigurationSnapshot } from '../api/client';
import { useWagoTranslations } from '../i18n';
import { emptyConfiguration, fieldLabel, pathLabel, words } from './model';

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
const snapshot: WagoConfigurationSnapshot = {
  ...emptyConfiguration,
  logicalChannels: [
    {
      id: 'door',
      physicalPointId: 'relay',
      profile: 'generic-digital-output',
      capabilities: ['output'],
      disconnectPolicy: { mode: 'watchdog', timeoutMs: 5000 },
    },
  ],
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
  return result.current.t;
}

describe.each([
  {
    language: 'en' as const,
    disconnect: 'On disconnect',
    modbus: 'Modbus',
    connections: 'Connections',
    configuration: 'Configuration',
  },
  {
    language: 'de' as const,
    disconnect: 'Bei Verbindungsabbruch',
    modbus: 'Modbus',
    connections: 'Verbindungen',
    configuration: 'Konfiguration',
  },
])('configuration path labels in $language', (expected) => {
  it("names a channel's field by the channel's own name", () => {
    const t = translations(expected.language);
    expect(pathLabel('$.logicalChannels[0].disconnectPolicy.mode', snapshot, { door: 'Door lock' }, t)).toBe(
      `Door lock · ${expected.disconnect}`,
    );
  });

  it('labels the Modbus section', () => {
    const t = translations(expected.language);
    expect(pathLabel('$.modbus', snapshot, {}, t)).toBe(expected.modbus);
    expect(pathLabel('$.modbus.connections', snapshot, {}, t)).toBe(expected.connections);
  });

  it('names a rejection of the whole configuration as such', () => {
    const t = translations(expected.language);
    expect(pathLabel('snapshot', snapshot, {}, t)).toBe(expected.configuration);
  });

  it('names the part a controller rejected like the part a validation refused', () => {
    const t = translations(expected.language);
    for (const path of ['logicalChannels[0].disconnectPolicy.mode', 'logicalChannels[1]', 'modbus.devices[0].unitId'])
      expect(pathLabel(`snapshot.${path}`, snapshot, { door: 'Door lock' }, t)).toBe(
        pathLabel(`$.${path}`, snapshot, { door: 'Door lock' }, t),
      );
    expect(pathLabel('snapshot.logicalChannels[0]', snapshot, { door: 'Door lock' }, t)).toBe('Door lock');
  });

  it('labels every Modbus connection and device field without the words() fallback', () => {
    const t = translations(expected.language);
    const keys = new Set([...Object.keys(rtu), ...Object.keys(tcp), ...Object.keys(device)].filter((k) => k !== 'id'));
    for (const key of keys) {
      const label = fieldLabel(key, t);
      expect(label, key).toBeTruthy();
      expect(label, key).not.toBe(words(key));
      expect(label, key).not.toMatch(/^(fields|modbus)\./);
    }
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { zigbeeApi } from './api';

const request = vi.hoisted(() => vi.fn(async (_url: string, _options?: unknown) => ({})));

vi.mock('@attraccess/plugins-frontend-sdk', () => ({
  createPluginApiClient: (base: string) => ({
    request: (path: string, options?: unknown) => request(`${base}${path}`, options),
  }),
}));

beforeEach(() => request.mockClear());

describe('the host routes the Zigbee section asks', () => {
  // `GET /api/devices/:provider/:deviceId` does not exist; the device with its parts and flows is at `.../details`.
  it('reads one device from its details', async () => {
    await zigbeeApi.device('zigbee2mqtt', '0x0001');
    expect(request).toHaveBeenCalledWith('/api/devices/zigbee2mqtt/0x0001/details', undefined);
  });

  it('renames and deletes at the device itself', async () => {
    await zigbeeApi.rename('zigbee2mqtt', '0x0001', 'Kiln');
    await zigbeeApi.remove('zigbee2mqtt', '0x0001');
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      '/api/devices/zigbee2mqtt/0x0001',
      '/api/devices/zigbee2mqtt/0x0001',
    ]);
  });

  // Which connection lists it, and removing it by force, are routes of the Zigbee2MQTT plugin.
  it('asks the Zigbee2MQTT plugin what only that knows', async () => {
    await zigbeeApi.zigbeeDevice('0x0001');
    await zigbeeApi.forceRemove('0x0001');
    expect(request.mock.calls).toEqual([
      ['/api/zigbee2mqtt/devices/0x0001', undefined],
      ['/api/zigbee2mqtt/devices/0x0001/force-remove', { method: 'POST' }],
    ]);
  });
});

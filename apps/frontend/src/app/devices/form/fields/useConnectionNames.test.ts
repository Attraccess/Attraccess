import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { DraftConnection } from '../model/draft';
import { useConnectionNames } from './useConnectionNames';

const state = vi.hoisted(() => ({ connections: [] as unknown[] }));
vi.mock('@attraccess/react-query-client', () => ({
  useMqttServersGetAll: () => ({ data: [{ id: 3, name: 'Hall' }] }),
}));
vi.mock('../DeviceFormContext', () => ({ useDeviceForm: () => ({ draft: { connections: state.connections } }) }));

const http = (uid: string, baseUrl: string, login: object, headers: object[] = []) =>
  ({ uid, kind: 'http', baseUrl, login, headers }) as unknown as DraftConnection;

it('tells connections to the same address apart by their login', () => {
  state.connections = [
    http('a', 'http://box', { type: 'none' }),
    http('b', 'http://box', { type: 'basic', username: 'bob' }),
    http('c', 'http://box', { type: 'bearer' }),
    http('d', 'http://box', { type: 'none' }, [{ name: 'X-Api-Key' }]),
    http('e', 'http://other', { type: 'basic', username: 'bob' }),
    { uid: 'f', kind: 'mqtt', serverId: 3 },
  ];
  const { result } = renderHook(() => useConnectionNames());
  expect((state.connections as DraftConnection[]).map(result.current)).toEqual([
    'HTTP: http://box · no login',
    'HTTP: http://box · bob',
    'HTTP: http://box · Access token',
    'HTTP: http://box · X-Api-Key',
    'HTTP: http://other',
    'MQTT: Hall',
  ]);
});

import type { MqttClientIdSettings } from '../mqtt-client-ids';
import { clientIdSettings } from './client-id-settings';

const saved = (change: Partial<MqttClientIdSettings> = {}): MqttClientIdSettings => ({
  clientIdMode: 'automatic',
  clientId: null,
  clientIdNamePosition: 'after',
  clientIdsByServer: [],
  ...change,
});
const ENTRY = { serverName: 'api-1', clientId: 'one' };

describe('clientIdSettings', () => {
  describe('of a request that only knows clientId', () => {
    it.each<[string, Parameters<typeof clientIdSettings>, Partial<MqttClientIdSettings>]>([
      ['no ID: automatic', [{}], { clientIdMode: 'automatic', clientId: null }],
      ['an empty ID: automatic', [{ clientId: '' }], { clientIdMode: 'automatic', clientId: null }],
      ['an ID: used as it is', [{ clientId: 'workshop' }], { clientIdMode: 'shared', clientId: 'workshop' }],
      [
        'the ID is cleared: automatic',
        [{ clientId: '' }, saved({ clientIdMode: 'shared', clientId: 'workshop' })],
        { clientIdMode: 'automatic', clientId: null },
      ],
      [
        'the saved ID comes back: the mode stays',
        [{ clientId: 'workshop' }, saved({ clientIdMode: 'with_server_name', clientId: 'workshop' })],
        { clientIdMode: 'with_server_name', clientId: 'workshop' },
      ],
      [
        'the null of a list comes back empty: the list stays',
        [{ clientId: '' }, saved({ clientIdMode: 'per_server', clientIdsByServer: [ENTRY] })],
        { clientIdMode: 'per_server', clientIdsByServer: [ENTRY] },
      ],
    ])('%s', (_case, args, expected) => {
      expect(clientIdSettings(...args)).toMatchObject(expected);
    });
  });

  it('drops what the chosen mode does not use', () => {
    const before = saved({ clientIdMode: 'per_server', clientIdsByServer: [ENTRY] });
    expect(clientIdSettings({ clientIdMode: 'shared', clientId: 'x' }, before).clientIdsByServer).toEqual([]);
    expect(clientIdSettings({ clientIdMode: 'automatic', clientId: 'x' }).clientId).toBeNull();
  });

  it.each(['shared', 'with_server_name'] as const)('refuses %s without an ID', (clientIdMode) => {
    expect(() => clientIdSettings({ clientIdMode })).toThrow(`clientId is required when clientIdMode is`);
    expect(() => clientIdSettings({ clientIdMode, clientId: '  ' })).toThrow('clientId is required');
  });

  it.each([
    ['serverName', { serverName: ' api-1 ', clientId: 'two' }],
    ['clientId', { serverName: 'api-2', clientId: 'one' }],
  ])('refuses the same %s twice', (field, second) => {
    expect(() => clientIdSettings({ clientIdMode: 'per_server', clientIdsByServer: [ENTRY, second] })).toThrow(
      `clientIdsByServer must not contain the same ${field} twice`,
    );
  });
});

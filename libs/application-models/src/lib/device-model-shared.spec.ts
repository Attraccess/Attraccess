import { CustomDeviceSetStateSchema, isSwitchAction } from './device-model-shared';
import { HttpDeviceDefinitionSchema } from './http-device';
import { MqttDeviceDefinitionSchema } from './mqtt-device';

const issuesOf = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  (result.error?.issues ?? []).map(({ path, message }) => [path.join('.'), message]);

const state = (key: string, connectionId: string | null = 'web') => ({
  key,
  name: key,
  type: 'number',
  source: { connectionId, path: connectionId ? '/s' : 'http://10.0.0.5/s' },
});

describe('the keys and IDs of a device definition', () => {
  it('takes an HTTP device whose keys and connection IDs are each used once', () => {
    const parsed = HttpDeviceDefinitionSchema.safeParse({
      connections: [
        { id: 'web', baseUrl: 'http://10.0.0.5' },
        { id: 'cloud', baseUrl: 'https://example.com' },
      ],
      states: [state('a'), state('b', 'cloud'), state('c', null)],
    });
    expect(issuesOf(parsed)).toEqual([]);
  });

  it('reports a key, an argument key and a connection ID that are used twice, and a connection that is not there', () => {
    const parsed = HttpDeviceDefinitionSchema.safeParse({
      connections: [
        { id: 'web', baseUrl: 'http://10.0.0.5' },
        { id: 'web', baseUrl: 'http://10.0.0.6' },
      ],
      states: [state('a'), state('a', 'nope')],
      actions: [
        {
          key: 'set',
          name: 'Set',
          arguments: [
            { key: 'x', name: 'X', type: 'text' },
            { key: 'x', name: 'Y', type: 'text' },
          ],
          request: { connectionId: 'web' },
        },
      ],
    });
    expect(issuesOf(parsed)).toEqual([
      ['states.1.key', 'This key is used twice'],
      ['actions.0.arguments.1.key', 'This key is used twice'],
      ['connections.1.id', 'This ID is used twice'],
      ['states.1.source.connectionId', 'Choose a connection of this device'],
    ]);
  });

  it('reports an event key of an MQTT device that is used twice', () => {
    const event = { key: 'pressed', name: 'Pressed', topic: 'e/pressed' };
    const parsed = MqttDeviceDefinitionSchema.safeParse({ serverId: 1, events: [event, event] });
    expect(issuesOf(parsed)).toEqual([['events.1.key', 'This key is used twice']]);
  });
});

describe('what an action sets', () => {
  it('asks for a state that is missing, and checks one that is not', () => {
    const message = (state: unknown) => issuesOf(CustomDeviceSetStateSchema.safeParse({ state, value: true }));
    expect(message(null)).toEqual([['state', 'Choose a state.']]);
    expect(message('1 relay')).toEqual([['state', 'Use letters, digits, - and _, starting with a letter']]);
    expect(message('relay')).toEqual([]);
  });

  it('is known without saying it for `on` and `off` together only', () => {
    const [on, off, other] = ['on', 'off', 'other'].map((key) => ({ key }));
    const known = ({ key }: { key: string }) => isSwitchAction(key, [on, off, other]);
    expect([on, off, other].map(known)).toEqual([true, true, false]);
    expect(isSwitchAction('on', [on, other])).toBe(false);
  });
});

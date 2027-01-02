import { Logger } from '@nestjs/common';
import { ClusterService } from '../cluster/cluster.service';
import { MqttClientIds, type MqttClientIdSettings } from './mqtt-client-ids';

const settings = (change: Partial<MqttClientIdSettings> = {}): MqttClientIdSettings => ({
  clientIdMode: 'automatic',
  clientId: null,
  clientIdNamePosition: 'after',
  clientIdsByServer: [],
  ...change,
});
const instance = (instanceName: string) => new MqttClientIds(new ClusterService(null, { instanceName }));

describe('MqttClientIds', () => {
  it('gives every process and every MQTT server its own automatic ID of 23 characters, the same for each connect', () => {
    const first = instance('api-1');
    const ids = [
      first.forServer({ id: 1, ...settings() }),
      first.forServer({ id: 2, ...settings() }),
      // Same host name: a second installation, or a container started with the same name.
      instance('api-1').forServer({ id: 1, ...settings() }),
    ];
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(/^attraccess-[0-9a-f]{12}$/);
    expect(ids[0]).toHaveLength(23);
    expect(first.forServer({ id: 1, ...settings() })).toBe(ids[0]);
  });

  it.each<[string, Partial<MqttClientIdSettings>, string]>([
    ['the entered ID unchanged', { clientIdMode: 'shared', clientId: 'workshop' }, 'workshop'],
    ['the name after the ID', { clientIdMode: 'with_server_name', clientId: 'workshop' }, 'workshop-api-1'],
    [
      'the name before the ID',
      { clientIdMode: 'with_server_name', clientId: 'workshop', clientIdNamePosition: 'before' },
      'api-1-workshop',
    ],
    [
      "this server's entry",
      {
        clientIdMode: 'per_server',
        clientIdsByServer: [
          { serverName: 'api-2', clientId: 'two' },
          { serverName: 'api-1', clientId: 'one' },
        ],
      },
      'one',
    ],
  ])('uses %s', (_case, change, expected) => {
    expect(instance('api-1').forServer({ id: 1, ...settings(change) })).toBe(expected);
  });

  it('uses the automatic ID for a server without an entry', () => {
    const ids = instance('api-3');
    const list = settings({
      clientIdMode: 'per_server',
      clientIdsByServer: [{ serverName: 'api-1', clientId: 'one' }],
    });
    expect(ids.forServer({ id: 1, ...list })).toBe(ids.forServer({ id: 1, ...settings() }));
  });

  it('gives unsaved settings the ID the saved server uses, or a new one', () => {
    const ids = instance('api-1');
    expect(ids.forSettings(settings(), 1)).toBe(ids.forServer({ id: 1, ...settings() }));
    expect(ids.forSettings(settings())).not.toBe(ids.forSettings(settings()));
  });

  it('names the running instances once each, this one first', async () => {
    const cluster = new ClusterService(null, { instanceName: 'api-2' });
    jest.spyOn(cluster.instances, 'live').mockResolvedValue(['api-3|a', 'api-1|b', cluster.instanceId, 'api-1|c']);
    expect(await new MqttClientIds(cluster).runningInstanceNames()).toEqual(['api-2', 'api-1', 'api-3']);
  });

  it('names only this instance while the others cannot be listed', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const cluster = new ClusterService(null, { instanceName: 'api-2' });
    jest.spyOn(cluster.instances, 'live').mockRejectedValue(new Error('Valkey is down'));
    expect(await new MqttClientIds(cluster).runningInstanceNames()).toEqual(['api-2']);
  });
});

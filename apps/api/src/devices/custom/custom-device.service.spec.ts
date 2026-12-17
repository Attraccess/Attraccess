import type {
  CustomDeviceDefinition,
  CustomDeviceDefinitionInput,
  CustomDeviceKind,
} from '@attraccess/application-models';
import type { MqttServerRecord } from '@attraccess/application-models';
import { projectAdministrationAuditEvent } from '../../audit/policies/administration';
import { ACTOR, BROKER, CustomDeviceRig } from './testing/custom-device-rig.test-fixture';

const secretHeader = (value: string | null) => ({ name: 'X-Key', value, secret: true });

const withSecrets = (
  password: string | null,
  { baseUrl = 'http://10.0.0.5', header = password }: { baseUrl?: string; header?: string | null } = {},
): CustomDeviceDefinitionInput => ({
  connections: [
    {
      id: 'web',
      kind: 'http',
      baseUrl,
      login: { type: 'basic', username: 'me', password },
      headers: [secretHeader(header), { name: 'Accept', value: 'text/plain' }],
    },
  ],
  states: [
    {
      key: 'power',
      name: 'Power',
      type: 'number',
      source: { kind: 'http', connectionId: 'web', headers: [secretHeader(header)] },
    },
  ],
  actions: [
    {
      key: 'on',
      name: 'On',
      request: { kind: 'http', connectionId: null, path: 'http://10.0.0.6/on', headers: [secretHeader(header)] },
    },
  ],
});

const places = [
  'connections.0.login.password',
  'connections.0.headers.0.value',
  'states.0.source.headers.0.value',
  'actions.0.request.headers.0.value',
];

describe('CustomDeviceService', () => {
  let rig: CustomDeviceRig;
  const save = (definition: object, id?: string, name = 'Laser', kind: CustomDeviceKind = 'http') => {
    const body = { name, definition: definition as Record<string, unknown> };
    return id === undefined ? rig.devices.create(kind, body, ACTOR) : rig.devices.update(kind, id, body, ACTOR);
  };
  const saveMqtt = (definition: object, id?: string, name = 'Laser') => save(definition, id, name, 'mqtt');
  const issuesOf = async (work: Promise<unknown>) => {
    const error = await work.then(
      () => null,
      (reason) => reason,
    );
    expect(error?.getStatus()).toBe(400);
    return Object.fromEntries(
      error.getResponse().issues.map(({ path, message }: { path: string; message: string }) => [path, message]),
    );
  };

  beforeEach(() => {
    rig = new CustomDeviceRig();
  });
  afterEach(() => rig.stop());

  it('stores secrets encrypted and never answers them', async () => {
    const device = await save(withSecrets('pa55'));
    expect(device.storedSecrets).toEqual(places);
    expect(
      JSON.stringify([device, await rig.devices.list('http'), await rig.devices.get('http', device.id)]),
    ).not.toContain('pa55');
    expect(device.definition.connections[0]).toMatchObject({ login: { username: 'me', password: null } });
    const stored = JSON.stringify(await rig.store.find(device.id));
    expect(stored).not.toContain('pa55');
    expect(stored.match(/"v1\.[^"]+"/g)).toHaveLength(4);
    expect(JSON.stringify(rig.recorded)).not.toContain('pa55');
  });

  it('keeps what is stored for a secret sent as null, also after connections moved', async () => {
    const { id } = await save(withSecrets('pa55'));
    const changed = withSecrets(null);
    changed.connections?.unshift({ id: 'other', kind: 'http', baseUrl: 'http://10.0.0.7' });
    const device = await save(changed, id);
    expect(device.storedSecrets).toEqual(places.map((path) => path.replace('connections.0', 'connections.1')));
    const { connections } = (await rig.store.find(id))?.definition as CustomDeviceDefinition;
    const [, web] = connections;
    expect(web.kind === 'http' && web.login.type === 'basic' && rig.encryption.decrypt(web.login.password ?? '')).toBe(
      'pa55',
    );
  });

  it('wants a secret again when it would go to another server', async () => {
    const { id } = await save(withSecrets('pa55'));
    const issues = await issuesOf(save(withSecrets(null, { baseUrl: 'http://10.0.0.99' }), id));
    expect(Object.keys(issues)).toEqual(places.slice(0, 3));
    expect(issues[places[0]]).toContain('The address changed');
    // Another path on the same server is fine.
    await expect(save(withSecrets(null, { baseUrl: 'http://10.0.0.5/api' }), id)).resolves.toMatchObject({ id });
  });

  it('tells a missing name together with everything else', async () => {
    const place = 'Enter one topic without + and #.';
    const connections = [{ id: 'broker', kind: 'mqtt', serverId: BROKER }];
    const state = (patch: object, topic: string) => ({
      key: 'on',
      name: 'On',
      type: 'boolean',
      source: { kind: 'mqtt', connectionId: 'broker', topic },
      ...patch,
    });
    await expect(issuesOf(saveMqtt({ connections, states: [state({}, 'a/#')] }, undefined, ''))).resolves.toEqual({
      name: 'Enter a name.',
      'states.0.source.topic': place,
    });
    const broken = await issuesOf(saveMqtt({ connections, states: [state({ name: '' }, 'a')] }, undefined, ''));
    expect(Object.keys(broken)).toEqual(['name', 'states.0.name']);
    await expect(saveMqtt({ connections }, undefined, '')).rejects.toThrow();
    expect(await rig.devices.list('mqtt')).toEqual([]);
  });

  it('wants every secret of a new device', async () => {
    expect(Object.keys(await issuesOf(save(withSecrets(null))))).toEqual(places);
    // An empty password is one.
    await expect(save(withSecrets('', { header: 'x' }))).resolves.toMatchObject({ storedSecrets: places });
  });

  it('names every place of an HTTP device that has to change', async () => {
    expect(await issuesOf(save({ states: [{ key: 'a b' }] }))).toHaveProperty(['states.0.key']);
    const http = (path: string, more: object = {}) => ({ kind: 'http', connectionId: null, path, ...more });
    const issues = await issuesOf(
      save({
        connections: [{ id: 'web', kind: 'http', baseUrl: 'http://host', headers: [{ name: 'A', value: null }] }],
        states: [
          { key: 'b', name: 'b', type: 'text', source: http('/status') },
          { key: 'c', name: 'c', type: 'text', source: http('http://me:pass@host/') },
        ],
        actions: [
          { key: 'a', name: 'a', request: http('http://host/{{args.gone}}') },
          {
            key: 'c',
            name: 'c',
            arguments: [{ key: 'url', name: 'url', type: 'text' }],
            request: http('{{args.url}}'),
          },
        ],
      }),
    );
    expect(Object.keys(issues).sort()).toEqual([
      'actions.0.request.path',
      'connections.0.headers.0.value',
      'states.0.source.path',
      'states.1.source.path',
    ]);
  });

  it('names every place of an MQTT device that has to change', async () => {
    const broker = { connectionId: 'broker' };
    const issues = await issuesOf(
      saveMqtt({
        connections: [{ id: 'broker', kind: 'mqtt', serverId: 99 }],
        availability: { ...broker, topic: 'a/#', path: 'a..b', online: 'x', offline: 'x' },
        states: [
          { key: 'a', name: 'a', type: 'enum', path: 'a..b', source: { kind: 'mqtt', ...broker, topic: 'a/+' } },
        ],
        events: [{ key: 'e', name: 'e', ...broker, topic: 'a/#/b', match: { path: '[', value: '' } }],
        actions: [
          {
            key: 'b',
            name: 'b',
            arguments: [{ key: 'c', name: 'c', type: 'choice', options: [{ value: 'x', name: 'x' }], default: 'y' }],
            request: { kind: 'mqtt', ...broker, topic: 'a/+', reply: { topic: 'a#' } },
          },
        ],
      }),
    );
    expect(Object.keys(issues).sort()).toEqual([
      'actions.0.arguments.0.default',
      'actions.0.request.reply.topic',
      'actions.0.request.topic',
      'availability.offline',
      'availability.path',
      'availability.topic',
      'connections.0.serverId',
      'events.0.match.path',
      'events.0.topic',
      'states.0.options',
      'states.0.path',
      'states.0.source.topic',
    ]);
  });

  describe('the kind of a device', () => {
    const mqttConnection = { id: 'broker', kind: 'mqtt', serverId: BROKER };
    const httpConnection = { id: 'web', kind: 'http', baseUrl: 'http://10.0.0.5' };
    const mqttState = {
      key: 'a',
      name: 'a',
      type: 'text',
      source: { kind: 'mqtt', connectionId: 'broker', topic: 'a' },
    };
    const httpState = { key: 'h', name: 'h', type: 'text', source: { kind: 'http', connectionId: 'web', path: '/' } };
    const mqttAction = {
      key: 'm',
      name: 'm',
      request: { kind: 'mqtt', connectionId: 'broker', topic: 'a/b', payload: 'x' },
    };
    const httpAction = {
      key: 'p',
      name: 'p',
      request: { kind: 'http', connectionId: null, path: 'http://10.0.0.5/p' },
    };

    it('lets an HTTP device have nothing of MQTT', async () => {
      const issues = await issuesOf(
        save({
          connections: [httpConnection, mqttConnection],
          availability: { connectionId: 'broker', topic: 'a/b', online: 'on', offline: 'off' },
          states: [httpState, mqttState],
          events: [{ key: 'e', name: 'e', connectionId: 'broker', topic: 'a/b' }],
          actions: [httpAction, mqttAction],
        }),
      );
      expect(Object.keys(issues).sort()).toEqual([
        'actions.1.request.kind',
        'availability',
        'connections.1.kind',
        'events.0',
        'states.1.source.kind',
      ]);
      expect(issues['connections.1.kind']).toBe('An HTTP device works over HTTP only.');
    });

    it('lets an MQTT device have nothing of HTTP, and exactly one server', async () => {
      const issues = await issuesOf(
        saveMqtt({
          connections: [mqttConnection, { id: 'second', kind: 'mqtt', serverId: BROKER }, httpConnection],
          states: [mqttState, httpState],
          actions: [mqttAction, httpAction],
        }),
      );
      expect(Object.keys(issues).sort()).toEqual([
        'actions.1.request.kind',
        'connections.1',
        'connections.2.kind',
        'states.1.source.kind',
      ]);
      expect(issues['connections.1']).toBe('An MQTT device uses one MQTT server.');
      expect(Object.keys(await issuesOf(saveMqtt({ states: [], events: [] })))).toEqual(['connections']);
    });

    it('accepts what fits, and answers a device of the other kind with 404', async () => {
      const http = await save({ connections: [httpConnection], states: [httpState], actions: [httpAction] });
      const mqtt = await saveMqtt({
        connections: [mqttConnection],
        availability: { connectionId: 'broker', topic: 'a/b', online: 'on', offline: 'off' },
        states: [mqttState],
        events: [{ key: 'e', name: 'e', connectionId: 'broker', topic: 'a/b' }],
        actions: [mqttAction],
      });
      expect([http.kind, mqtt.kind]).toEqual(['http', 'mqtt']);
      expect((await rig.devices.list('http')).map(({ id }) => id)).toEqual([http.id]);
      expect((await rig.devices.list('mqtt')).map(({ id }) => id)).toEqual([mqtt.id]);
      await expect(rig.devices.get('mqtt', http.id)).rejects.toMatchObject({ status: 404 });
      await expect(save({}, mqtt.id)).rejects.toMatchObject({ status: 404 });
      await expect(rig.devices.remove(http.id, ACTOR, 'mqtt')).rejects.toMatchObject({ status: 404 });
      expect(await rig.devices.get('http', http.id)).toMatchObject({ id: http.id, kind: 'http' });
    });
  });

  it('refuses to delete an MQTT server that a device uses, with the names', async () => {
    const server = { id: BROKER, name: 'Workshop broker' } as MqttServerRecord;
    await expect(rig.serverChecks.assertRemovable(server)).resolves.toBeUndefined();
    const { id } = await saveMqtt({ connections: [{ id: 'broker', kind: 'mqtt', serverId: BROKER }] });
    await expect(rig.serverChecks.assertRemovable(server)).rejects.toMatchObject({
      status: 409,
      response: { code: 'MQTT_SERVER_USED_BY_DEVICES', devices: [{ id, name: 'Laser' }] },
    });
    await rig.devices.remove(id, ACTOR);
    await expect(rig.serverChecks.assertRemovable(server)).resolves.toBeUndefined();
  });

  it('records who created, changed and deleted a device, in a form the audit log accepts', async () => {
    const { id } = await save(withSecrets('pa55'), undefined, `Laser\n${'x'.repeat(300)}`);
    await save(withSecrets(null), id);
    await rig.devices.remove(id, ACTOR);
    expect(rig.recorded.map(({ action }) => action)).toEqual([
      'custom_device.created',
      'custom_device.updated',
      'custom_device.deleted',
    ]);
    expect(rig.recorded[1].details).toEqual({
      deviceId: id,
      deviceKind: 'http',
      deviceName: 'Laser',
      connections: 1,
      states: 1,
      events: 0,
      actions: 1,
    });
    for (const { action, subject, details } of rig.recorded) {
      const event = { action, actorId: 1, subjectType: subject.type, subjectId: subject.id as number, details };
      expect(projectAdministrationAuditEvent(event as never)).not.toBeNull();
    }
  });

  it('tells the directory of changes, and answers 404 for a device that is gone', async () => {
    const changed = jest.fn();
    rig.registry.onChange(changed);
    const { id } = await save({});
    expect(changed).toHaveBeenCalledWith({ kind: 'changed', key: 'http' });
    await rig.devices.remove(id, ACTOR);
    await expect(rig.devices.get(id)).rejects.toMatchObject({ status: 404 });
    await expect(save({}, id)).rejects.toMatchObject({ status: 404 });
    await expect(rig.devices.remove(id, ACTOR)).rejects.toMatchObject({ status: 404 });
  });
});

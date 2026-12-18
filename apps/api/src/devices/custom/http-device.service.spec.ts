import type { HttpDeviceDefinition, HttpDeviceDefinitionInput } from '@attraccess/application-models';
import { projectAdministrationAuditEvent } from '../../audit/policies/administration';
import { ACTOR, CustomDeviceRig } from './testing/custom-device-rig.test-fixture';

const secretHeader = (value: string | null) => ({ name: 'X-Key', value, secret: true });

const withSecrets = (
  password: string | null,
  { baseUrl = 'http://10.0.0.5', header = password }: { baseUrl?: string; header?: string | null } = {},
): HttpDeviceDefinitionInput => ({
  connections: [
    {
      id: 'web',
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
      source: { connectionId: 'web', headers: [secretHeader(header)] },
    },
  ],
  actions: [
    {
      key: 'on',
      name: 'On',
      request: { connectionId: null, path: 'http://10.0.0.6/on', headers: [secretHeader(header)] },
    },
  ],
});

const places = [
  'connections.0.login.password',
  'connections.0.headers.0.value',
  'states.0.source.headers.0.value',
  'actions.0.request.headers.0.value',
];

describe('HttpDeviceService', () => {
  let rig: CustomDeviceRig;
  const save = (definition: object, id?: string, name = 'Laser') =>
    id === undefined
      ? rig.httpDevices.create(name, definition, ACTOR)
      : rig.httpDevices.update(id, name, definition, ACTOR);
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
    expect(JSON.stringify([device, await rig.httpDevices.list(), await rig.httpDevices.get(device.id)])).not.toContain(
      'pa55',
    );
    expect(device.definition.connections[0]).toMatchObject({ login: { username: 'me', password: null } });
    const stored = JSON.stringify(await rig.httpStore.find(device.id));
    expect(stored).not.toContain('pa55');
    expect(stored.match(/"v1\.[^"]+"/g)).toHaveLength(4);
    expect(JSON.stringify(rig.recorded)).not.toContain('pa55');
  });

  it('answers a device without a kind, and with the shape of an HTTP device', async () => {
    const device = await save(withSecrets('pa55'));
    expect(Object.keys(device).sort()).toEqual(['createdAt', 'definition', 'id', 'name', 'storedSecrets', 'updatedAt']);
    expect(Object.keys(device.definition).sort()).toEqual(['actions', 'connections', 'model', 'states', 'type']);
  });

  it('keeps what is stored for a secret sent as null, also after connections moved', async () => {
    const { id } = await save(withSecrets('pa55'));
    const changed = withSecrets(null);
    changed.connections?.unshift({ id: 'other', baseUrl: 'http://10.0.0.7' });
    const device = await save(changed, id);
    expect(device.storedSecrets).toEqual(places.map((path) => path.replace('connections.0', 'connections.1')));
    const { connections } = (await rig.httpStore.find(id))?.definition as HttpDeviceDefinition;
    const [, web] = connections;
    expect(web.login.type === 'basic' && rig.encryption.decrypt(web.login.password ?? '')).toBe('pa55');
  });

  it('wants a secret again when it would go to another server', async () => {
    const { id } = await save(withSecrets('pa55'));
    const issues = await issuesOf(save(withSecrets(null, { baseUrl: 'http://10.0.0.99' }), id));
    expect(Object.keys(issues)).toEqual(places.slice(0, 3));
    expect(issues[places[0]]).toContain('The address changed');
    // Another path on the same server is fine.
    await expect(save(withSecrets(null, { baseUrl: 'http://10.0.0.5/api' }), id)).resolves.toMatchObject({ id });
  });

  it('wants every secret of a new device', async () => {
    expect(Object.keys(await issuesOf(save(withSecrets(null))))).toEqual(places);
    // An empty password is one.
    await expect(save(withSecrets('', { header: 'x' }))).resolves.toMatchObject({ storedSecrets: places });
  });

  it('tells a missing name together with everything else', async () => {
    const issues = await issuesOf(save({ states: [{ key: 'a b' }] }, undefined, ''));
    expect(Object.keys(issues)).toEqual(['name', 'states.0.key', 'states.0.name', 'states.0.type', 'states.0.source']);
    expect(await rig.httpDevices.list()).toEqual([]);
  });

  it('names every place of an HTTP device that has to change', async () => {
    const http = (path: string, more: object = {}) => ({ connectionId: null, path, ...more });
    const issues = await issuesOf(
      save({
        connections: [{ id: 'web', baseUrl: 'http://host', headers: [{ name: 'A', value: null }] }],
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

  it('wants requests to go through a connection of the device, or to a full address', async () => {
    const issues = await issuesOf(
      save({
        connections: [{ id: 'web', baseUrl: 'http://10.0.0.5' }],
        states: [{ key: 'a', name: 'a', type: 'text', source: { connectionId: 'gone', path: '/' } }],
        actions: [{ key: 'b', name: 'b', request: { connectionId: 'also-gone' } }],
      }),
    );
    expect(Object.keys(issues).sort()).toEqual(['actions.0.request.connectionId', 'states.0.source.connectionId']);
  });

  describe('what only an MQTT device has', () => {
    const state = { key: 'h', name: 'h', type: 'text', source: { connectionId: 'web', path: '/' } };
    const connections = [{ id: 'web', baseUrl: 'http://10.0.0.5' }];

    const NO_SUCH_FIELD = 'An HTTP device has no such field.';

    it.each([
      ['an availability', { availability: { topic: 'a/b', online: 'on', offline: 'off' } }, 'availability'],
      ['events', { events: [{ key: 'e', name: 'e', topic: 'a/b' }] }, 'events'],
      ['a server', { serverId: 1 }, 'serverId'],
      ['a discovery ID', { discoveryId: 'abc' }, 'discoveryId'],
    ])('is not accepted: %s, told at that field', async (_what, extra, place) => {
      const issues = await issuesOf(save({ connections, states: [state], ...extra }));
      expect(issues).toEqual({ [place]: NO_SUCH_FIELD });
      expect(await rig.httpDevices.list()).toEqual([]);
    });

    it('tells each field of an MQTT device on its own, in German too', async () => {
      const error = await save({ connections, states: [state], serverId: 1, events: [] }).catch((reason) => reason);
      expect(error.getResponse().issues).toEqual([
        { path: 'serverId', message: NO_SUCH_FIELD, messageDe: 'Ein HTTP-Gerät hat dieses Feld nicht.' },
        { path: 'events', message: NO_SUCH_FIELD, messageDe: 'Ein HTTP-Gerät hat dieses Feld nicht.' },
      ]);
    });

    it.each([
      [
        'a kind on the connection',
        { connections: [{ id: 'web', kind: 'http', baseUrl: 'http://10.0.0.5' }] },
        ['connections.0.kind'],
      ],
      [
        'a kind on the source',
        { states: [{ ...state, source: { ...state.source, kind: 'http' } }] },
        ['states.0.source.kind'],
      ],
      [
        'a topic in the source',
        { states: [{ ...state, source: { ...state.source, topic: 'a/b' } }] },
        ['states.0.source.topic'],
      ],
      [
        'an MQTT request',
        { actions: [{ key: 'm', name: 'm', request: { connectionId: 'web', topic: 'a/b', payload: 'x' } }] },
        ['actions.0.request.topic', 'actions.0.request.payload'],
      ],
    ])('is not accepted in what is nested: %s, told at that field', async (_what, patch, places) => {
      const issues = await issuesOf(save({ connections, states: [state], ...patch }));
      expect(issues).toMatchObject(Object.fromEntries(places.map((place) => [place, NO_SUCH_FIELD])));
      expect(Object.values(issues).join(' ')).not.toContain('Unrecognized key');
    });
  });

  it('accepts what fits', async () => {
    const device = await save({
      connections: [{ id: 'web', baseUrl: 'http://10.0.0.5' }],
      states: [{ key: 'h', name: 'h', type: 'text', source: { connectionId: 'web', path: '/' } }],
      actions: [{ key: 'p', name: 'p', request: { connectionId: null, path: 'http://10.0.0.5/p' } }],
    });
    expect((await rig.httpDevices.list()).map(({ id }) => id)).toEqual([device.id]);
    expect(await rig.httpDevices.get(device.id)).toMatchObject({ id: device.id, name: 'Laser' });
  });

  it('records who created, changed and deleted a device, in a form the audit log accepts', async () => {
    const { id } = await save(withSecrets('pa55'), undefined, `Laser\n${'x'.repeat(300)}`);
    await save(withSecrets(null), id);
    await rig.httpDevices.remove(id, ACTOR);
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
    await rig.httpDevices.remove(id, ACTOR);
    await expect(rig.httpDevices.get(id)).rejects.toMatchObject({ status: 404 });
    await expect(save({}, id)).rejects.toMatchObject({ status: 404 });
    await expect(rig.httpDevices.remove(id, ACTOR)).rejects.toMatchObject({ status: 404 });
  });

  it('knows nothing of the devices of the other kind', async () => {
    const { id } = await rig.mqttDevices.create('Plug', { serverId: 1 }, ACTOR);
    await expect(rig.httpDevices.get(id)).rejects.toMatchObject({ status: 404 });
    await expect(save({}, id)).rejects.toMatchObject({ status: 404 });
    expect(await rig.httpDevices.list()).toEqual([]);
  });
});

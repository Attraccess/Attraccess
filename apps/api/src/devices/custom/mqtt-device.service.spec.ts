import type { MqttServerRecord } from '@attraccess/application-models';
import { projectAdministrationAuditEvent } from '../../audit/policies/administration';
import { ACTOR, BROKER, CustomDeviceRig } from './testing/custom-device-rig.test-fixture';

const state = (patch: object, topic: string) => ({
  key: 'on',
  name: 'On',
  type: 'boolean',
  source: { topic },
  ...patch,
});

describe('MqttDeviceService', () => {
  let rig: CustomDeviceRig;
  const save = (definition: object, id?: string, name = 'Laser') =>
    id === undefined
      ? rig.mqttDevices.create(name, definition, ACTOR)
      : rig.mqttDevices.update(id, name, definition, ACTOR);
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

  it('keeps what a device is recognised by when it is saved without it, as the form does', async () => {
    const picture = { logo: 'zigbee2mqtt' };
    const { id } = await save({ serverId: BROKER, states: [state({}, 'a/b')], picture });
    const saved = await save({ serverId: BROKER, states: [state({}, 'a/c')] }, id);
    expect(saved.definition.picture).toEqual(picture);
  });

  it('answers a device without a kind, without secrets and with the shape of an MQTT device', async () => {
    const device = await save({ serverId: BROKER, states: [state({}, 'a/b')] });
    expect(Object.keys(device).sort()).toEqual(['createdAt', 'definition', 'id', 'name', 'updatedAt']);
    expect(Object.keys(device.definition).sort()).toEqual([
      'actions',
      'availability',
      'discoveryId',
      'events',
      'serverId',
      'states',
    ]);
    expect(await rig.mqttDevices.get(device.id)).toEqual(device);
  });

  it('tells a missing name together with everything else', async () => {
    const place = 'Enter one topic without + and #.';
    await expect(issuesOf(save({ serverId: BROKER, states: [state({}, 'a/#')] }, undefined, ''))).resolves.toEqual({
      name: 'Enter a name.',
      'states.0.source.topic': place,
    });
    const broken = await issuesOf(save({ serverId: BROKER, states: [state({ name: '' }, 'a')] }, undefined, ''));
    expect(Object.keys(broken)).toEqual(['name', 'states.0.name']);
    await expect(save({ serverId: BROKER }, undefined, '')).rejects.toThrow();
    expect(await rig.mqttDevices.list()).toEqual([]);
  });

  it('names every place of an MQTT device that has to change', async () => {
    const issues = await issuesOf(
      save({
        serverId: 99,
        availability: { topic: 'a/#', path: 'a..b', online: 'x', offline: 'x' },
        states: [{ key: 'a', name: 'a', type: 'enum', path: 'a..b', source: { topic: 'a/+' } }],
        events: [{ key: 'e', name: 'e', topic: 'a/#/b', match: { path: '[', value: '' } }],
        actions: [
          {
            key: 'b',
            name: 'b',
            arguments: [{ key: 'c', name: 'c', type: 'choice', options: [{ value: 'x', name: 'x' }], default: 'y' }],
            request: { topic: 'a/+', reply: { topic: 'a#' } },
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
      'events.0.match.path',
      'events.0.topic',
      'serverId',
      'states.0.options',
      'states.0.path',
      'states.0.source.topic',
    ]);
    expect(issues['serverId']).toBe('This server does not exist.');
  });

  it('wants exactly one server, and one that exists', async () => {
    expect(Object.keys(await issuesOf(save({ states: [] })))).toEqual(['serverId']);
    expect(Object.keys(await issuesOf(save({ serverId: 0 })))).toEqual(['serverId']);
    expect(Object.keys(await issuesOf(save({ serverId: 'one' })))).toEqual(['serverId']);
    expect(Object.keys(await issuesOf(save({ serverId: [BROKER] })))).toEqual(['serverId']);
    expect(Object.keys(await issuesOf(save({ serverId: BROKER + 1 })))).toEqual(['serverId']);
    await expect(save({ serverId: BROKER })).resolves.toMatchObject({ definition: { serverId: BROKER } });
  });

  describe('what only an HTTP device has', () => {
    it.each([
      ['connections', { connections: [{ id: 'web', baseUrl: 'http://10.0.0.5' }] }, 'connections'],
      ['a kind', { kind: 'mqtt' }, 'kind'],
      [
        'a connection ID in a source',
        { states: [state({ source: { topic: 'a', connectionId: 'broker' } }, 'a')] },
        'states.0.source.connectionId',
      ],
      [
        'a kind in a source',
        { states: [state({ source: { topic: 'a', kind: 'mqtt' } }, 'a')] },
        'states.0.source.kind',
      ],
      [
        'an HTTP request',
        { actions: [{ key: 'p', name: 'p', request: { topic: 'a/b', path: 'http://10.0.0.5/p' } }] },
        'actions.0.request.path',
      ],
      [
        'a connection ID in the availability',
        { availability: { connectionId: 'b', topic: 'a', online: 'x', offline: 'y' } },
        'availability.connectionId',
      ],
      [
        'a connection ID in an event',
        { events: [{ key: 'e', name: 'e', topic: 'a', connectionId: 'broker' }] },
        'events.0.connectionId',
      ],
    ])('is not accepted: %s, told at that field', async (_what, extra, place) => {
      const issues = await issuesOf(save({ serverId: BROKER, ...extra }));
      expect(issues).toMatchObject({ [place]: 'An MQTT device has no such field.' });
      expect(Object.values(issues).join(' ')).not.toContain('Unrecognized key');
      expect(await rig.mqttDevices.list()).toEqual([]);
    });

    it('is not accepted: an HTTP source', async () => {
      const issues = await issuesOf(
        save({ serverId: BROKER, states: [state({ source: { path: '/status', pollSeconds: 30 } }, 'a')] }),
      );
      expect(issues).toMatchObject({
        'states.0.source.path': 'An MQTT device has no such field.',
        'states.0.source.pollSeconds': 'An MQTT device has no such field.',
      });
      expect(Object.values(issues).join(' ')).toMatch(/expected string/);
    });

    it('tells the connections of an HTTP device at that field, in German too', async () => {
      const error = await save({ serverId: BROKER, connections: [] }).catch((reason) => reason);
      expect(error.getResponse().issues).toEqual([
        {
          path: 'connections',
          message: 'An MQTT device has no such field.',
          messageDe: 'Ein MQTT-Gerät hat dieses Feld nicht.',
        },
      ]);
    });
  });

  it('accepts what fits, and knows nothing of the devices of the other kind', async () => {
    const mqtt = await save({
      serverId: BROKER,
      availability: { topic: 'a/b', online: 'on', offline: 'off' },
      states: [state({}, 'a')],
      events: [{ key: 'e', name: 'e', topic: 'a/b' }],
      actions: [{ key: 'm', name: 'm', request: { topic: 'a/b', payload: 'x' } }],
    });
    const http = await rig.httpDevices.create('Web', {}, ACTOR);
    expect((await rig.mqttDevices.list()).map(({ id }) => id)).toEqual([mqtt.id]);
    await expect(rig.mqttDevices.get(http.id)).rejects.toMatchObject({ status: 404 });
    await expect(save({ serverId: BROKER }, http.id)).rejects.toMatchObject({ status: 404 });
    await expect(rig.mqttDevices.remove(http.id, ACTOR)).rejects.toMatchObject({ status: 404 });
  });

  it('refuses to delete an MQTT server that a device uses, with the names', async () => {
    const server = { id: BROKER, name: 'Workshop broker' } as MqttServerRecord;
    await expect(rig.serverChecks.assertRemovable(server)).resolves.toBeUndefined();
    const { id } = await save({ serverId: BROKER });
    await expect(rig.serverChecks.assertRemovable(server)).rejects.toMatchObject({
      status: 409,
      response: { code: 'MQTT_SERVER_USED_BY_DEVICES', devices: [{ id, name: 'Laser' }] },
    });
    await rig.mqttDevices.remove(id, ACTOR);
    await expect(rig.serverChecks.assertRemovable(server)).resolves.toBeUndefined();
  });

  it('does not count an HTTP device against an MQTT server', async () => {
    const server = { id: BROKER, name: 'Workshop broker' } as MqttServerRecord;
    await rig.httpDevices.create('Web', { connections: [{ id: 'web', baseUrl: 'http://10.0.0.5' }] }, ACTOR);
    await expect(rig.serverChecks.assertRemovable(server)).resolves.toBeUndefined();
  });

  it('records who created, changed and deleted a device, in a form the audit log accepts', async () => {
    const { id } = await save({ serverId: BROKER, states: [state({}, 'a')] }, undefined, `Laser\n${'x'.repeat(300)}`);
    await save({ serverId: BROKER }, id);
    await rig.mqttDevices.remove(id, ACTOR);
    expect(rig.recorded.map(({ action }) => action)).toEqual([
      'custom_device.created',
      'custom_device.updated',
      'custom_device.deleted',
    ]);
    expect(rig.recorded[1].details).toEqual({
      deviceId: id,
      deviceKind: 'mqtt',
      deviceName: 'Laser',
      connections: 1,
      states: 0,
      events: 0,
      actions: 0,
    });
    for (const { action, subject, details } of rig.recorded) {
      const event = { action, actorId: 1, subjectType: subject.type, subjectId: subject.id as number, details };
      expect(projectAdministrationAuditEvent(event as never)).not.toBeNull();
    }
  });

  it('records who said that a device stays beside another one, and changes nothing else', async () => {
    const { id } = await save({ serverId: BROKER });
    const before = await rig.mqttDevices.get(id);
    const changed = jest.fn();
    rig.registry.onChange(changed);
    await rig.mqttDevices.setKeptBeside(id, 'zigbee2mqtt 0x1', ACTOR);
    expect(rig.recorded.at(-1)).toMatchObject({ action: 'custom_device.updated', actor: ACTOR });
    expect(await rig.mqttDevices.keptBeside()).toEqual(new Map([[id, 'zigbee2mqtt 0x1']]));
    expect(await rig.mqttDevices.get(id)).toEqual(before);
    expect(changed).not.toHaveBeenCalled();
    const gone = '4b8e5c1e-2a0f-4d0c-9d6e-0f6c6e3f7a11';
    await expect(rig.mqttDevices.setKeptBeside(gone, 'x', ACTOR)).rejects.toMatchObject({ status: 404 });
  });

  it('tells the directory of changes, and answers 404 for a device that is gone', async () => {
    const changed = jest.fn();
    rig.registry.onChange(changed);
    const { id } = await save({ serverId: BROKER });
    expect(changed).toHaveBeenCalledWith({ kind: 'changed', key: 'mqtt' });
    await rig.mqttDevices.remove(id, ACTOR);
    await expect(rig.mqttDevices.get(id)).rejects.toMatchObject({ status: 404 });
    await expect(save({ serverId: BROKER }, id)).rejects.toMatchObject({ status: 404 });
    await expect(rig.mqttDevices.remove(id, ACTOR)).rejects.toMatchObject({ status: 404 });
  });
});

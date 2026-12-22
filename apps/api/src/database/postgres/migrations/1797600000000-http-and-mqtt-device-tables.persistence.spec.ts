import { HttpDeviceDefinitionSchema, MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { DataSource, MigrationInterface } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { DevicesInCore1797200000000 } from './1797200000000-devices-in-core';
import { HttpAndMqttDeviceTables1797600000000 } from './1797600000000-http-and-mqtt-device-tables';
import { postgresMigrations } from './index';
import { httpDescriptionOf } from '../../../devices/custom/model/http-description';
import { mqttDescriptionOf } from '../../../devices/custom/model/mqtt-description';
import type { SavedDeviceNode } from '../../../devices/directory/device-flow-lookup.port';
import { missingIn, useOf } from '../../../devices/directory/node-use';

jest.setTimeout(180_000);

const index = postgresMigrations.indexOf(HttpAndMqttDeviceTables1797600000000 as never);
const earlier = postgresMigrations.slice(0, index);
const beforeDevices = postgresMigrations.slice(0, postgresMigrations.indexOf(DevicesInCore1797200000000 as never));
type Row = Record<string, unknown>;

/** Encrypted values as the update to devices stored them: the update must carry them over without reading them. */
const SEALED = { password: 'v1.sealed-password', header: 'v1.sealed-header', action: 'v1.sealed-action-header' };

const web = {
  id: 'web',
  kind: 'http',
  baseUrl: 'http://10.0.0.5',
  login: { type: 'basic', username: 'me', password: SEALED.password },
  headers: [{ name: 'X-Key', value: SEALED.header, secret: true }],
};
const broker = (serverId: number, id = `mqtt_${serverId}`) => ({ id, kind: 'mqtt', serverId });
const httpState = (key: string) => ({
  key,
  name: key,
  type: 'number',
  path: null,
  unit: null,
  factor: null,
  onValue: null,
  offValue: null,
  options: [],
  cumulative: false,
  source: { kind: 'http', connectionId: 'web', method: 'GET', path: '/s', headers: [], body: '', pollSeconds: 30 },
});
const mqttState = (key: string, connectionId: string) => ({
  key,
  name: key,
  type: 'number',
  path: null,
  unit: null,
  factor: null,
  onValue: null,
  offValue: null,
  options: [],
  cumulative: false,
  source: { kind: 'mqtt', connectionId, topic: `t/${key}`, qos: null, staleAfterMinutes: null },
});
const httpAction = (key: string) => ({
  key,
  name: key,
  arguments: [],
  waitForAnswer: true,
  timeoutSeconds: 30,
  request: {
    kind: 'http',
    connectionId: 'web',
    method: 'POST',
    path: `/${key}`,
    headers: [{ name: 'X-Act', value: SEALED.action, secret: true }],
    body: '',
  },
});
const mqttAction = (key: string, connectionId: string) => ({
  key,
  name: key,
  arguments: [],
  waitForAnswer: true,
  timeoutSeconds: 30,
  request: { kind: 'mqtt', connectionId, topic: `c/${key}`, payload: key, qos: null, retain: null, reply: null },
});
const event = (key: string, connectionId: string) => ({
  key,
  name: key,
  connectionId,
  topic: `e/${key}`,
  qos: null,
  includeRetained: false,
  match: null,
});
const online = (connectionId: string) => ({ connectionId, topic: 'lwt', path: null, online: 'on', offline: 'off' });

/** What a later migration takes out of the strict schemas. */
const withoutTypeAndModel = (definition: unknown) =>
  Object.fromEntries(Object.entries(definition as Row).filter(([key]) => key !== 'type' && key !== 'model'));

const base = { type: 'plug', model: null, discoveryId: null, availability: null, states: [], events: [], actions: [] };

describe('HttpAndMqttDeviceTables1797600000000 (persistence)', () => {
  let source: DataSource;
  let logs: string[] = [];
  const ids = { meter: randomUUID(), plug: randomUUID(), httpFirst: randomUUID(), mqttFirst: randomUUID() };
  const created = new Date('2026-01-02T03:04:05.000Z');
  const updated = new Date('2026-02-03T04:05:06.000Z');

  const watchLogs = () => {
    for (const level of ['log', 'warn', 'error', 'debug'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation((line: unknown) => void logs.push(String(line)));
  };
  afterEach(async () => {
    jest.restoreAllMocks();
    await closeTestDataSource(source);
    logs = [];
  });
  const open = async (migrations: (new () => MigrationInterface)[]) => {
    source = await createTestDataSource({ migrations, migrationsRun: true });
    watchLogs();
  };

  const q = <T = Row>(sql: string, values: unknown[] = []): Promise<T[]> => source.query(sql, values);
  const one = async (sql: string, values: unknown[] = []): Promise<number> =>
    (await q<{ id: number }>(sql, values))[0].id;
  const addServer = (name: string) =>
    one(`INSERT INTO "mqtt_server" ("name", "host", "port") VALUES ($1, 'localhost', 1883) RETURNING "id"`, [name]);
  const addDevice = (id: string, name: string, definition: object) =>
    q(
      `INSERT INTO "custom_device" ("id", "name", "definition", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5)`,
      [id, name, JSON.stringify({ ...base, ...definition }), created, updated],
    );
  async function addFlow(name: string, nodes: [id: string, type: string, data: object][]): Promise<number> {
    const id = await one(`INSERT INTO "flow" ("name", "enabled", "scope") VALUES ($1, true, 'global') RETURNING "id"`, [
      name,
    ]);
    for (const [at, [nodeId, type, data]] of nodes.entries())
      await q(
        `INSERT INTO "resource_flow_node" ("id", "type", "data", "flowId", "positionX", "positionY") VALUES ($1, $2, $3, $4, $5, 1)`,
        [nodeId, type, JSON.stringify(data), id, at * 100],
      );
    return id;
  }
  async function migrate(migration: MigrationInterface = new HttpAndMqttDeviceTables1797600000000()): Promise<void> {
    const runner = source.createQueryRunner();
    await runner.startTransaction();
    try {
      await migration.up(runner);
      await runner.commitTransaction();
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  const table = (name: 'http_device' | 'mqtt_device') =>
    q<{ id: string; name: string; definition: Row; createdAt: Date; updatedAt: Date }>(
      `SELECT "id", "name", "definition", "createdAt", "updatedAt" FROM "${name}" ORDER BY "name"`,
    );
  const nodeData = async (flowId: number) =>
    Object.fromEntries(
      (
        await q<{ id: string; data: Row }>(`SELECT "id", "data" FROM "resource_flow_node" WHERE "flowId" = $1`, [
          flowId,
        ])
      ).map(({ id, data }) => [id, data]),
    );
  const tables = async () =>
    (
      await q<{ name: string }>(
        `SELECT "table_name" AS "name" FROM "information_schema"."tables" WHERE "table_schema" = current_schema() ORDER BY 1`,
      )
    ).map(({ name }) => name);
  const control = (deviceId: string, extra: Row = {}) => ({ provider: 'custom', deviceId, action: 'a', ...extra });
  /** Every moved row is a definition the API reads as one of its kind. */
  const expectKindShapes = async () => {
    // Type and model are in the definitions of this update's time; a later migration takes them out of the strict schemas.
    for (const { definition } of await table('http_device'))
      HttpDeviceDefinitionSchema.parse(withoutTypeAndModel(definition));
    for (const { definition } of await table('mqtt_device'))
      MqttDeviceDefinitionSchema.parse(withoutTypeAndModel(definition));
  };

  it('moves an HTTP device and an MQTT device to the tables of their kinds, with their flows', async () => {
    await open(earlier);
    const server = await addServer('Workshop');
    await addDevice(ids.meter, 'Meter', {
      connections: [web],
      states: [httpState('temp')],
      actions: [httpAction('reset')],
    });
    await addDevice(ids.plug, 'Plug', {
      discoveryId: 'plug-1',
      connections: [broker(server)],
      availability: online(`mqtt_${server}`),
      states: [mqttState('power', `mqtt_${server}`)],
      events: [event('pressed', `mqtt_${server}`)],
      actions: [mqttAction('on', `mqtt_${server}`)],
    });
    const flow = await addFlow('Use', [
      ['m', 'output.device.control', control(ids.meter)],
      ['p', 'processing.device.wait', control(ids.plug, { part: 'main' })],
      ['c', 'output.device.control', { provider: 'companion', deviceId: '3' }],
      ['gone', 'output.device.control', control(randomUUID())],
    ]);
    const stopped = await addFlow('Stopped', []);
    await q(`UPDATE "flow" SET "stopped" = $1 WHERE "id" = $2`, [
      JSON.stringify({
        canvas: 'sealed',
        problems: [],
        receivers: [],
        deviceNodes: [
          { nodeId: 'x', type: 'output.device.control', data: control(ids.plug, { label: 'device' }) },
          { nodeId: 'y', type: 'output.device.control', data: { provider: 'companion', deviceId: '3' } },
        ],
      }),
      stopped,
    ]);

    await migrate();

    expect(await table('http_device')).toEqual([
      {
        id: ids.meter,
        name: 'Meter',
        createdAt: created,
        updatedAt: updated,
        definition: {
          type: 'plug',
          model: null,
          connections: [{ id: 'web', baseUrl: 'http://10.0.0.5', login: web.login, headers: web.headers }],
          states: [
            {
              ...httpState('temp'),
              source: { connectionId: 'web', method: 'GET', path: '/s', headers: [], body: '', pollSeconds: 30 },
            },
          ],
          actions: [
            {
              ...httpAction('reset'),
              request: {
                connectionId: 'web',
                method: 'POST',
                path: '/reset',
                headers: [{ name: 'X-Act', value: SEALED.action, secret: true }],
                body: '',
              },
            },
          ],
        },
      },
    ]);
    expect(await table('mqtt_device')).toEqual([
      {
        id: ids.plug,
        name: 'Plug',
        createdAt: created,
        updatedAt: updated,
        definition: {
          type: 'plug',
          model: null,
          discoveryId: 'plug-1',
          serverId: server,
          availability: { topic: 'lwt', path: null, online: 'on', offline: 'off' },
          states: [{ ...mqttState('power', ''), source: { topic: 't/power', qos: null, staleAfterMinutes: null } }],
          events: [
            { key: 'pressed', name: 'pressed', topic: 'e/pressed', qos: null, includeRetained: false, match: null },
          ],
          actions: [
            {
              ...mqttAction('on', ''),
              request: { topic: 'c/on', payload: 'on', qos: null, retain: null, reply: null },
            },
          ],
        },
      },
    ]);
    expect(JSON.stringify(await table('http_device'))).toContain(SEALED.password);
    await expectKindShapes();
    expect(await nodeData(flow)).toEqual({
      m: control(ids.meter, { provider: 'http' }),
      p: control(ids.plug, { provider: 'mqtt', part: 'main' }),
      c: { provider: 'companion', deviceId: '3' },
      gone: control(expect.any(String) as never),
    });
    const [{ stopped: kept }] = await q<{ stopped: { canvas: string; deviceNodes: { data: Row }[] } }>(
      `SELECT "stopped" FROM "flow" WHERE "id" = $1`,
      [stopped],
    );
    expect(kept.canvas).toBe('sealed');
    expect(kept.deviceNodes.map(({ data }) => data.provider)).toEqual(['mqtt', 'companion']);
    expect(await tables()).not.toContain('custom_device');
    expect(await tables()).not.toContain('device_split_notice');
    expect(logs).toEqual([]);
  });

  it('keeps only the first kind and server of a row that mixes them, without a word', async () => {
    await open(earlier);
    const [first, second] = [await addServer('Workshop'), await addServer('Roof')];
    await addDevice(ids.httpFirst, 'Machine', {
      discoveryId: 'machine-1',
      connections: [web, broker(first)],
      availability: online(`mqtt_${first}`),
      states: [httpState('temp'), mqttState('power', `mqtt_${first}`)],
      events: [event('pressed', `mqtt_${first}`)],
      actions: [httpAction('reset'), mqttAction('on', `mqtt_${first}`)],
    });
    await addDevice(ids.mqttFirst, 'Twin', {
      connections: [broker(second), web, broker(first)],
      availability: online(`mqtt_${first}`),
      states: [mqttState('a', `mqtt_${second}`), mqttState('b', `mqtt_${first}`), httpState('temp')],
      events: [event('e1', `mqtt_${first}`), event('e2', `mqtt_${second}`)],
      actions: [mqttAction('b_on', `mqtt_${first}`), mqttAction('a_on', `mqtt_${second}`), httpAction('reset')],
    });
    const flow = await addFlow('Use', [
      ['kept', 'output.device.control', control(ids.httpFirst, { action: 'reset', parts: ['main'] })],
      ['lost', 'output.device.control', control(ids.httpFirst, { action: 'on', parts: ['main'] })],
      ['twinLost', 'output.device.control', control(ids.mqttFirst, { action: 'b_on', parts: ['main'] })],
    ]);

    await migrate();

    const [machine] = await table('http_device');
    expect(machine.id).toBe(ids.httpFirst);
    expect(machine.definition).not.toHaveProperty('events');
    expect((machine.definition.states as Row[]).map(({ key }) => key)).toEqual(['temp']);
    expect((machine.definition.actions as Row[]).map(({ key }) => key)).toEqual(['reset']);
    expect((machine.definition.connections as Row[]).map(({ id }) => id)).toEqual(['web']);

    const [twin] = await table('mqtt_device');
    expect(twin.id).toBe(ids.mqttFirst);
    expect(twin.definition.serverId).toBe(second);
    expect(twin.definition.availability).toBeNull();
    expect((twin.definition.states as Row[]).map(({ key }) => key)).toEqual(['a']);
    expect((twin.definition.events as Row[]).map(({ key }) => key)).toEqual(['e2']);
    expect((twin.definition.actions as Row[]).map(({ key }) => key)).toEqual(['a_on']);
    expect(await table('http_device')).toHaveLength(1);
    await expectKindShapes();
    // A node that used what the row lost names an action the device page and the flow check report as missing.
    const described = new Map<string, DeviceDescription>([
      [
        machine.id,
        httpDescriptionOf({
          ...machine,
          definition: HttpDeviceDefinitionSchema.parse(withoutTypeAndModel(machine.definition)),
        }),
      ],
      [
        twin.id,
        mqttDescriptionOf({
          ...twin,
          definition: MqttDeviceDefinitionSchema.parse(withoutTypeAndModel(twin.definition)),
        }),
      ],
    ]);
    const missing = Object.entries(await nodeData(flow)).map(([id, data]) => {
      const use = useOf({ id, type: 'output.device.control', data } as SavedDeviceNode);
      return [id, data.provider, missingIn(described.get(String(data.deviceId)) ?? null, use)];
    });
    expect(missing.sort()).toEqual([
      ['kept', 'http', null],
      ['lost', 'http', 'action_missing'],
      ['twinLost', 'mqtt', 'action_missing'],
    ]);
    expect(await tables()).not.toContain('device_split_notice');
    expect(logs).toEqual([]);
  });

  it('treats a row without a connection as HTTP, as only HTTP can send to an address of its own', async () => {
    await open(earlier);
    await addDevice(ids.meter, 'Empty', {});
    await migrate();
    expect((await table('http_device')).map(({ name }) => name)).toEqual(['Empty']);
  });

  it('changes nothing when it runs again, and cannot be undone', async () => {
    await open(earlier);
    await addDevice(ids.meter, 'Meter', { connections: [web], states: [httpState('temp')] });
    const flow = await addFlow('Use', [['m', 'output.device.control', control(ids.meter)]]);
    await migrate();
    const [devices, nodes] = [await table('http_device'), await nodeData(flow)];

    await migrate();

    expect(await table('http_device')).toEqual(devices);
    expect(await table('mqtt_device')).toEqual([]);
    expect(await nodeData(flow)).toEqual(nodes);
    await expect(new HttpAndMqttDeviceTables1797600000000().down()).rejects.toThrow('Restore the database backup');
  });

  it('fails without changing anything when a device is already in the table of its kind', async () => {
    await open(earlier);
    await addDevice(ids.meter, 'Meter', { connections: [web] });
    await q(
      `CREATE TABLE "http_device" ("id" uuid NOT NULL, "name" text NOT NULL, "definition" jsonb NOT NULL, ` +
        `"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_http_device" PRIMARY KEY ("id"))`,
    );
    await q(`INSERT INTO "http_device" ("id", "name", "definition") VALUES ($1, 'Other', '{}')`, [ids.meter]);

    await expect(migrate()).rejects.toThrow('PK_http_device');

    expect(await tables()).toContain('custom_device');
    expect((await q(`SELECT "name" FROM "custom_device"`)).map(({ name }) => name)).toEqual(['Meter']);
    expect((await table('http_device')).map(({ name }) => name)).toEqual(['Other']);
  });

  it('makes devices of one kind of a 2.0.x installation with HTTP and MQTT nodes', async () => {
    await open(beforeDevices);
    const [server, other] = [await addServer('Workshop'), await addServer('Roof')];
    const laser = await one(`INSERT INTO "resource" ("name", "type") VALUES ('Laser', 'machine') RETURNING "id"`);
    const flow = await one(
      `INSERT INTO "flow" ("name", "enabled", "scope", "resourceId") VALUES ('Main', true, 'resource', $1) RETURNING "id"`,
      [laser],
    );
    const nodes: [string, string, object][] = [
      ['start', 'input.resource.usage.started', {}],
      ['mqtt', 'output.mqtt.sendMessage', { serverId: server, topic: 'laser/power', payload: 'ON' }],
      ['mqtt2', 'output.mqtt.sendMessage', { serverId: other, topic: 'roof/light', payload: 'ON' }],
      ['http', 'output.http.sendRequest', { url: 'http://10.0.0.5/start', method: 'GET' }],
    ];
    for (const [at, [id, type, data]] of nodes.entries())
      await q(
        `INSERT INTO "resource_flow_node" ("id", "type", "data", "resourceId", "flowId", "positionX", "positionY") VALUES ($1, $2, $3, $4, $5, $6, 1)`,
        [id, type, JSON.stringify(data), laser, flow, at * 100],
      );

    await migrate(new DevicesInCore1797200000000());
    const logged = logs.length;
    await migrate();
    expect(logs.slice(logged)).toEqual([]);

    const [http] = await table('http_device');
    const mqtt = await table('mqtt_device');
    expect(http.name).toBe('Laser (HTTP)');
    expect(http.definition).toMatchObject({ connections: [{ baseUrl: 'http://10.0.0.5' }] });
    expect(mqtt.map(({ name }) => name)).toEqual(['Laser (MQTT, Roof)', 'Laser (MQTT, Workshop)']);
    expect(mqtt.map(({ definition }) => definition.serverId).sort()).toEqual([server, other].sort());
    for (const { definition } of [http, ...mqtt]) expect(JSON.stringify(definition)).not.toContain('"kind"');

    const data = await nodeData(flow);
    expect(data.http).toMatchObject({ provider: 'http', deviceId: http.id });
    expect(data.mqtt).toMatchObject({
      provider: 'mqtt',
      deviceId: mqtt.find((d) => d.definition.serverId === server)?.id,
    });
    expect(data.mqtt2).toMatchObject({
      provider: 'mqtt',
      deviceId: mqtt.find((d) => d.definition.serverId === other)?.id,
    });
    expect(await tables()).not.toContain('custom_device');
  });
});

import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { HttpAndMqttDevices1797300000000 } from './1797300000000-http-and-mqtt-devices';
import { postgresMigrations } from './index';

jest.setTimeout(180_000);

const earlier = postgresMigrations.slice(0, postgresMigrations.indexOf(HttpAndMqttDevices1797300000000 as never));
type Row = Record<string, unknown>;

/** Encrypted values as the update to devices stored them: the update must carry them over without reading them. */
const SEALED = {
  password: 'v1.sealed-password',
  header: 'v1.sealed-header',
  action: 'v1.sealed-action-header',
};
const SECRET_TEXTS = Object.values(SEALED);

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
  source: { kind: 'http', connectionId: 'web', method: 'GET', path: '/s', headers: [], body: '', pollSeconds: 30 },
});
const mqttState = (key: string, connectionId: string) => ({
  key,
  name: key,
  type: 'number',
  source: { kind: 'mqtt', connectionId, topic: `t/${key}`, qos: null, staleAfterMinutes: null },
});
const httpAction = (key: string) => ({
  key,
  name: key,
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

const base = { type: 'plug', model: null, discoveryId: null, availability: null, states: [], events: [], actions: [] };

describe('HttpAndMqttDevices1797300000000 (persistence)', () => {
  let source: DataSource;
  let logs: string[] = [];
  const ids = {
    meter: randomUUID(),
    plug: randomUUID(),
    machine: randomUUID(),
    tie: randomUUID(),
    twin: randomUUID(),
  };

  beforeEach(async () => {
    for (const level of ['log', 'warn'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation((line: unknown) => void logs.push(String(line)));
    source = await createTestDataSource({ migrations: earlier, migrationsRun: true });
    logs = [];
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await closeTestDataSource(source);
  });

  const q = <T = Row>(sql: string, values: unknown[] = []): Promise<T[]> => source.query(sql, values);
  const one = async (sql: string, values: unknown[] = []): Promise<number> =>
    (await q<{ id: number }>(sql, values))[0].id;
  const addServer = (name: string) =>
    one(`INSERT INTO "mqtt_server" ("name", "host", "port") VALUES ($1, 'localhost', 1883) RETURNING "id"`, [name]);
  const addDevice = (id: string, name: string, definition: object) =>
    q(`INSERT INTO "custom_device" ("id", "name", "definition") VALUES ($1, $2, $3)`, [
      id,
      name,
      JSON.stringify({ ...base, ...definition }),
    ]);
  async function addFlow(name: string, nodes: [id: string, type: string, data: object][]): Promise<number> {
    const id = await one(`INSERT INTO "flow" ("name", "enabled", "scope") VALUES ($1, true, 'global') RETURNING "id"`, [
      name,
    ]);
    for (const [index, [nodeId, type, data]] of nodes.entries())
      await q(
        `INSERT INTO "resource_flow_node" ("id", "type", "data", "flowId", "positionX", "positionY") VALUES ($1, $2, $3, $4, $5, 1)`,
        [nodeId, type, JSON.stringify(data), id, index * 100],
      );
    return id;
  }
  async function migrate(): Promise<void> {
    const runner = source.createQueryRunner();
    await runner.startTransaction();
    try {
      await new HttpAndMqttDevices1797300000000().up(runner);
      await runner.commitTransaction();
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  const devices = () =>
    q<{ id: string; kind: string; name: string; definition: Row; createdAt: Date }>(
      `SELECT "id", "kind", "name", "definition", "createdAt" FROM "custom_device" ORDER BY "name"`,
    );
  const nodeData = async (flowId: number) =>
    Object.fromEntries(
      (
        await q<{ id: string; data: Row }>(`SELECT "id", "data" FROM "resource_flow_node" WHERE "flowId" = $1`, [
          flowId,
        ])
      ).map(({ id, data }) => [id, data]),
    );

  async function world() {
    const [first, second] = [await addServer('Workshop'), await addServer('Roof')];
    await addDevice(ids.meter, 'Meter', {
      connections: [web],
      states: [httpState('temp')],
      actions: [httpAction('reset')],
    });
    await addDevice(ids.plug, 'Plug', {
      connections: [broker(first)],
      availability: online(`mqtt_${first}`),
      states: [mqttState('power', `mqtt_${first}`)],
      events: [event('pressed', `mqtt_${first}`)],
      actions: [mqttAction('on', `mqtt_${first}`)],
    });
    await addDevice(ids.machine, 'Machine', {
      discoveryId: 'machine-1',
      connections: [web, broker(first)],
      availability: online(`mqtt_${first}`),
      states: [httpState('temp'), mqttState('power', `mqtt_${first}`), mqttState('energy', `mqtt_${first}`)],
      events: [event('pressed', `mqtt_${first}`)],
      actions: [httpAction('reset'), mqttAction('on', `mqtt_${first}`), mqttAction('off', `mqtt_${first}`)],
    });
    await addDevice(ids.tie, 'Tie', {
      connections: [web, broker(first)],
      states: [httpState('temp'), mqttState('power', `mqtt_${first}`)],
    });
    await addDevice(ids.twin, 'Twin', {
      connections: [broker(first), broker(second)],
      states: [mqttState('a', `mqtt_${first}`), mqttState('b', `mqtt_${second}`)],
      actions: [mqttAction('b_on', `mqtt_${second}`)],
    });
    return { first, second };
  }

  it('gives every device its kind and keeps ID, name and secrets of one that is not mixed', async () => {
    await world();
    const before = await q<{ id: string; name: string; definition: Row; createdAt: Date }>(
      `SELECT "id", "name", "definition", "createdAt" FROM "custom_device"`,
    );
    await migrate();
    const after = await devices();
    for (const [id, kind] of [
      [ids.meter, 'http'],
      [ids.plug, 'mqtt'],
    ]) {
      const was = before.find((device) => device.id === id)!;
      expect(after.find((device) => device.id === id)).toMatchObject({
        kind,
        name: was.name,
        createdAt: was.createdAt,
      });
    }
    const meter = after.find(({ id }) => id === ids.meter)!;
    expect(JSON.stringify(meter.definition)).toBe(
      JSON.stringify(before.find(({ id }) => id === ids.meter)!.definition),
    );
    expect(after.map(({ name }) => name)).toEqual([
      'Machine (HTTP)',
      'Machine (MQTT)',
      'Meter',
      'Plug',
      'Tie (HTTP)',
      'Tie (MQTT)',
      'Twin (MQTT Roof)',
      'Twin (MQTT Workshop)',
    ]);
    expect((await q(`SELECT 1 FROM "custom_device" WHERE "kind" IS NULL`)).length).toBe(0);
  });

  it('splits a mixed device: the half with more states and actions keeps the ID, the HTTP one on a tie', async () => {
    await world();
    await migrate();
    const byName = Object.fromEntries((await devices()).map((device) => [device.name, device]));
    // Machine: 2 states and 2 actions on the MQTT side, 1 and 1 on the HTTP side.
    expect(byName['Machine (MQTT)']).toMatchObject({ id: ids.machine, kind: 'mqtt' });
    expect(byName['Machine (HTTP)']).toMatchObject({ kind: 'http' });
    expect(byName['Machine (HTTP)'].id).not.toBe(ids.machine);
    expect(byName['Tie (HTTP)'].id).toBe(ids.tie);
    expect(byName['Tie (MQTT)'].id).not.toBe(ids.tie);

    const machineHttp = byName['Machine (HTTP)'].definition as Row;
    const machineMqtt = byName['Machine (MQTT)'].definition as Row;
    expect((machineHttp.connections as Row[]).map(({ id }) => id)).toEqual(['web']);
    expect((machineHttp.states as Row[]).map(({ key }) => key)).toEqual(['temp']);
    expect((machineHttp.actions as Row[]).map(({ key }) => key)).toEqual(['reset']);
    expect([machineHttp.availability, machineHttp.events, machineHttp.discoveryId]).toEqual([null, [], null]);
    expect((machineMqtt.connections as Row[]).map(({ kind }) => kind)).toEqual(['mqtt']);
    expect((machineMqtt.states as Row[]).map(({ key }) => key)).toEqual(['power', 'energy']);
    expect((machineMqtt.events as Row[]).map(({ key }) => key)).toEqual(['pressed']);
    expect((machineMqtt.actions as Row[]).map(({ key }) => key)).toEqual(['on', 'off']);
    expect(machineMqtt.availability).toMatchObject({ topic: 'lwt' });
    expect(machineMqtt.discoveryId).toBe('machine-1');
    // The secrets went along as stored, to the half that uses them.
    expect(JSON.stringify(machineHttp)).toContain(SEALED.password);
    expect(JSON.stringify(machineHttp)).toContain(SEALED.header);
    expect(JSON.stringify(machineHttp)).toContain(SEALED.action);
    expect(JSON.stringify(machineMqtt)).not.toMatch(/v1\./);
    // Both halves are what their kind allows.
    expect((machineMqtt.states as Row[]).every(({ source }) => (source as Row).kind === 'mqtt')).toBe(true);
  });

  it('splits a device of two MQTT servers by server', async () => {
    const { first, second } = await world();
    await migrate();
    const byName = Object.fromEntries((await devices()).map((device) => [device.name, device]));
    const [roof, workshop] = [byName['Twin (MQTT Roof)'], byName['Twin (MQTT Workshop)']];
    expect(roof.id).toBe(ids.twin);
    expect((roof.definition as { connections: Row[] }).connections).toEqual([broker(second)]);
    expect((workshop.definition as { connections: Row[] }).connections).toEqual([broker(first)]);
    expect([roof, workshop].map(({ kind }) => kind)).toEqual(['mqtt', 'mqtt']);
  });

  it('points flow nodes at the half that has what they name, and counts what cannot be told', async () => {
    await world();
    const mixed = (data: object) => ({ provider: 'custom', deviceId: ids.machine, part: 'main', ...data });
    const flow = await addFlow('Machine flow', [
      ['reset', 'output.device.control', mixed({ parts: ['main'], action: 'reset', label: 'a' })],
      ['switch', 'output.device.control', mixed({ parts: ['main'], action: 'on', label: 'b' })],
      ['temp', 'processing.device.read-state', mixed({ state: 'temp' })],
      ['power', 'input.device.state-changed', mixed({ state: 'power', startWhen: 'any' })],
      ['press', 'input.device.event', mixed({ event: 'pressed' })],
      ['wait', 'processing.device.wait', mixed({ waitFor: 'event', event: 'pressed', timeout: 5 })],
      ['health', 'input.device.health-changed', mixed({ startWhen: 'any' })],
      ['gone', 'output.device.control', mixed({ parts: ['main'], action: 'nothing' })],
      ['meter', 'output.device.control', { provider: 'custom', deviceId: ids.meter, parts: ['main'], action: 'reset' }],
      ['plug', 'input.device.event', { provider: 'custom', deviceId: ids.plug, part: 'main', event: 'pressed' }],
      ['dangling', 'input.device.event', { provider: 'custom', deviceId: randomUUID(), part: 'main', event: 'x' }],
      ['other', 'output.device.control', { provider: 'companion', deviceId: '7', parts: ['main'], action: 'lock' }],
      ['plain', 'processing.set-variable', { name: 'a' }],
    ]);
    await migrate();
    const [httpHalf] = await q<{ id: string }>(`SELECT "id" FROM "custom_device" WHERE "name" = 'Machine (HTTP)'`);
    const data = await nodeData(flow);
    const at = (id: string) => [data[id].provider, data[id].deviceId];
    expect(at('reset')).toEqual(['http', httpHalf.id]);
    expect(at('temp')).toEqual(['http', httpHalf.id]);
    for (const id of ['switch', 'power', 'press', 'wait', 'health', 'gone'])
      expect(at(id)).toEqual(['mqtt', ids.machine]);
    expect(at('meter')).toEqual(['http', ids.meter]);
    expect(at('plug')).toEqual(['mqtt', ids.plug]);
    expect(data.dangling.provider).toBe('mqtt');
    expect(at('other')).toEqual(['companion', '7']);
    expect(data.plain).toEqual({ name: 'a' });
    // Everything else the node says stays as it was.
    expect(data.reset).toMatchObject({ parts: ['main'], action: 'reset', label: 'a', part: 'main' });
    // The health node and the node of a key that is gone could not be told apart.
    const notice = await q<Row>(`SELECT * FROM "device_split_notice" WHERE "name" = 'Machine'`);
    expect(notice).toMatchObject([
      { httpDeviceId: httpHalf.id, mqttDeviceId: ids.machine, otherMqttDeviceIds: [], unresolvedNodes: 2 },
    ]);
    expect(await q(`SELECT 1 FROM "resource_flow_node" WHERE "data" ->> 'provider' = 'custom'`)).toEqual([]);
  });

  it('rewrites the devices a stopped flow uses', async () => {
    await world();
    const flow = await addFlow('Stopped', []);
    const stopped = {
      stoppedAt: new Date().toISOString(),
      canvas: 'v1.canvas',
      problems: [],
      receivers: [],
      deviceNodes: [
        {
          nodeId: 'a',
          type: 'output.device.control',
          data: { provider: 'custom', deviceId: ids.machine, action: 'reset' },
        },
        {
          nodeId: 'b',
          type: 'input.device.event',
          data: { provider: 'custom', deviceId: ids.machine, event: 'pressed' },
        },
        { nodeId: 'c', type: 'processing.device.read-state', data: { provider: 'custom', deviceId: ids.meter } },
        { nodeId: 'd', type: 'output.device.control', data: { provider: 'companion', deviceId: '7' } },
      ],
    };
    await q(`UPDATE "flow" SET "stopped" = $1 WHERE "id" = $2`, [JSON.stringify(stopped), flow]);
    await migrate();
    const [{ stopped: after }] = await q<{ stopped: typeof stopped }>(`SELECT "stopped" FROM "flow" WHERE "id" = $1`, [
      flow,
    ]);
    const [httpHalf] = await q<{ id: string }>(`SELECT "id" FROM "custom_device" WHERE "name" = 'Machine (HTTP)'`);
    expect(after.deviceNodes.map(({ nodeId, data }) => [nodeId, data.provider, data.deviceId])).toEqual([
      ['a', 'http', httpHalf.id],
      ['b', 'mqtt', ids.machine],
      ['c', 'http', ids.meter],
      ['d', 'companion', '7'],
    ]);
    expect(after.canvas).toBe('v1.canvas');
    // A stopped flow does not keep which state a node reads: it stays with the device that kept the ID.
    expect(await q(`SELECT "unresolvedNodes" FROM "device_split_notice" WHERE "name" = 'Machine'`)).toEqual([
      { unresolvedNodes: null },
    ]);
  });

  it('keeps a notice of every split, and logs names and IDs without secrets', async () => {
    await world();
    await migrate();
    const notices = await q<Row>(
      `SELECT "name", "httpDeviceId", "mqttDeviceId", "otherMqttDeviceIds" FROM "device_split_notice" ORDER BY "name"`,
    );
    expect(notices.map(({ name }) => name)).toEqual(['Machine', 'Tie', 'Twin']);
    const twin = notices[2];
    expect(twin.httpDeviceId).toBeNull();
    expect((twin.otherMqttDeviceIds as string[]).length).toBe(1);
    const log = logs.join('\n');
    expect(log).toContain('"Machine"');
    expect(log).toContain(ids.machine);
    for (const secret of SECRET_TEXTS) expect(log).not.toContain(secret);
    expect(log).not.toContain('10.0.0.5');
    // Meter and Plug were not split.
    expect(log).not.toContain('"Meter"');
  });

  it('changes nothing when it runs again, and refuses to be undone', async () => {
    await world();
    await migrate();
    const [devicesBefore, noticesBefore] = [
      await devices(),
      await q(`SELECT * FROM "device_split_notice" ORDER BY "id"`),
    ];
    await migrate();
    expect(await devices()).toEqual(devicesBefore);
    expect(await q(`SELECT * FROM "device_split_notice" ORDER BY "id"`)).toEqual(noticesBefore);
    await expect(new HttpAndMqttDevices1797300000000().down()).rejects.toThrow('cannot be undone');
  });

  it('runs on an installation without devices', async () => {
    await migrate();
    expect(await devices()).toEqual([]);
    expect(await q(`SELECT * FROM "device_split_notice"`)).toEqual([]);
  });
});

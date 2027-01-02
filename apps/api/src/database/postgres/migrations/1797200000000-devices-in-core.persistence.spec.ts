import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getNodeDataSchema, type ResourceFlowNodeType } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { earlierEncryption } from '../../../test-utils/earlier-encryption.test-fixture';
import { CustomDeviceRig } from '../../../devices/custom/testing/custom-device-rig.test-fixture';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import type { ResourceFlowSaveDto } from '../../../resources/flows/dto/index';
import { flowsOfResource, NamedFlowsService } from '../../../resources/flows/named-flows.service';
import { FlowDocumentValidatorService } from '../../../resources/flows/repair/flow-document-validator.service';
import { FlowRepairService } from '../../../resources/flows/repair/flow-repair.service';
import { ResourceFlowsService } from '../../../resources/flows/resource-flows.service';
import { TypeOrmFlowGraphStore } from '../../adapters/flows/typeorm-flow-graph.store';
import { TypeOrmFlowResourceDirectory } from '../../adapters/flows/typeorm-flow-resource-directory';
import { unitOfWorkFor } from '../../adapters/shared-unit-of-work';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { createSqliteSource } from '../../sqlite/sqlite-source';
import { copyMigratedSqlite, disposeMigratedSqliteTemplate } from '../../sqlite/sqlite-import.test-fixture';
import { postgresMigrations } from './index';
import { DevicesInCore1797200000000 } from './1797200000000-devices-in-core';
import { FlowEditorMode1797400000000 } from './1797400000000-flow-editor-mode';
import { HttpAndMqttDeviceTables1797600000000 } from './1797600000000-http-and-mqtt-device-tables';
import { FlowEditLease1798000000000 } from './1798000000000-flow-edit-lease';
import { FailedSessionEnd1798600000000 } from './1798600000000-failed-session-end';
import { noFlowEditSessions } from '../../../resources/flows/edit-session/no-edit-mode.test-fixture';

jest.setTimeout(180_000);
afterAll(disposeMigratedSqliteTemplate);

const SECRET = 'a-secret-of-this-installation-0123456789';
const earlier = postgresMigrations.slice(0, postgresMigrations.indexOf(DevicesInCore1797200000000 as never));
const encryption = earlierEncryption(SECRET);

type Row = Record<string, unknown>;

describe('DevicesInCore1797200000000 (persistence)', () => {
  let source: DataSource;
  let logs: string[] = [];
  const savedSecret = process.env.AUTH_SESSION_SECRET;

  beforeEach(async () => {
    process.env.AUTH_SESSION_SECRET = SECRET;
    for (const level of ['log', 'warn'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation((line: unknown) => void logs.push(String(line)));
    source = await createTestDataSource({ migrations: earlier, migrationsRun: true });
    logs = [];
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    if (savedSecret === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = savedSecret;
    await closeTestDataSource(source);
  });

  const q = <T = Row>(sql: string, values: unknown[] = []): Promise<T[]> => source.query(sql, values);
  const one = async (sql: string, values: unknown[] = []): Promise<number> =>
    (await q<{ id: number }>(sql, values))[0].id;
  const addResource = (name: string) =>
    one(`INSERT INTO "resource" ("name", "type") VALUES ($1, 'machine') RETURNING "id"`, [name]);
  const addServer = () =>
    one(`INSERT INTO "mqtt_server" ("name", "host", "port") VALUES ('Broker', 'localhost', 1883) RETURNING "id"`);
  const addPc = () => one(`INSERT INTO "companion_device" ("name", "tokenHash") VALUES ('Desk', 'x') RETURNING "id"`);

  async function addFlow(
    name: string,
    resourceId: number | null,
    nodes: [id: string, type: string, data?: object][],
    wires: [source: string, target: string, handle?: string | null][] = [],
    enabled = true,
  ): Promise<number> {
    const id = await one(
      `INSERT INTO "flow" ("name", "enabled", "scope", "resourceId") VALUES ($1, $2, $3, $4) RETURNING "id"`,
      [name, enabled, resourceId === null ? 'global' : 'resource', resourceId],
    );
    for (const [index, [nodeId, type, data]] of nodes.entries())
      await q(
        `INSERT INTO "resource_flow_node" ("id", "type", "data", "resourceId", "flowId", "positionX", "positionY") VALUES ($1, $2, $3, $4, $5, $6, 1.5)`,
        [nodeId, type, JSON.stringify(data ?? {}), resourceId, id, index * 100],
      );
    for (const [from, to, handle] of wires)
      await q(
        `INSERT INTO "resource_flow_edge" ("id", "source", "sourceHandle", "target", "targetHandle", "resourceId", "flowId") VALUES ($1, $2, $3, $4, 'input', $5, $6)`,
        [`${from}-${to}`, from, handle ?? null, to, resourceId, id],
      );
    return id;
  }

  async function migrate(): Promise<void> {
    const runner = source.createQueryRunner();
    await runner.startTransaction();
    try {
      await new DevicesInCore1797200000000().up(runner);
      // The entities the later steps read know the editor mode, which the next migration adds.
      await new FlowEditorMode1797400000000().up(runner);
      await runner.commitTransaction();
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  const nodesOf = (flowId: number) =>
    q<{ id: string; type: string; data: Row }>(
      `SELECT "id", "type", "data" FROM "resource_flow_node" WHERE "flowId" = $1 ORDER BY "positionX"`,
      [flowId],
    );
  const devices = () =>
    q<{ id: string; name: string; definition: Row }>(
      `SELECT "id", "name", "definition" FROM "custom_device" ORDER BY "name"`,
    );
  const stoppedOf = async (flowId: number) =>
    (
      await q<{ stopped: { canvas: string; problems: Row[]; receivers: Row[]; deviceNodes: Row[] } | null }>(
        `SELECT "stopped" FROM "flow" WHERE "id" = $1`,
        [flowId],
      )
    )[0].stopped;

  it('stores the topic on which a device says that it is online as its online report', async () => {
    const [server, lamp] = [await addServer(), await addResource('Lamp')];
    const set = { status: 'unhealthy', identifier: 'plug', reason: 'No power at the plug' };
    const health = await addFlow(
      'Health',
      lamp,
      [
        ['msg', 'input.mqtt.message.received', { serverId: server, topic: 'zigbee2mqtt/Lamp/availability' }],
        ['is', 'processing.if', { path: 'payload.state', comparisonOperator: '=', comparisonValue: 'online' }],
        ['down', 'output.resource.health.set', set],
      ],
      [
        ['msg', 'is'],
        ['is', 'down', 'output-false'],
      ],
    );
    await migrate();

    const [device, ...others] = await devices();
    expect(others).toEqual([]);
    expect(device).toMatchObject({
      name: 'Lamp',
      definition: {
        events: [],
        availability: {
          topic: 'zigbee2mqtt/Lamp/availability',
          path: 'state',
          online: 'online',
          offline: 'offline',
        },
      },
    });
    const nodes = await nodesOf(health);
    expect(nodes.map(({ type }) => type)).toEqual([
      'input.device.health-changed',
      'processing.if',
      'output.resource.health.set',
    ]);
    for (const { type, data } of nodes)
      expect(getNodeDataSchema(type as ResourceFlowNodeType).safeParse(data).error).toBeUndefined();
    expect(nodes[2].data).toEqual(set);
    expect(logs).toEqual([expect.stringContaining('was converted to devices')]);
  });

  it('converts realistic flows, keeps everything around the nodes and writes only valid settings', async () => {
    const [server, pc] = [await addServer(), await addPc()];
    const [laser, saw] = [await addResource('Laser'), await addResource('Saw')];
    const power = await addFlow(
      'Power',
      laser,
      [
        ['on', 'input.resource.usage.started'],
        [
          'send',
          'output.mqtt.sendMessage',
          { serverId: server, topic: 'cmnd/{{resource.name}}/Power', payload: 'ON', responseTopic: 'stat/+' },
        ],
        ['check', 'processing.if', { path: 'response.payload.POWER', comparisonOperator: '=', comparisonValue: 'ON' }],
        ['lock', 'output.companion.unlock-pc', { deviceId: pc }],
      ],
      [
        ['on', 'send'],
        ['send', 'check', 'output'],
        ['check', 'lock', 'output-true'],
      ],
    );
    const sensor = await addFlow(
      'Sensor',
      laser,
      [
        ['msg', 'input.mqtt.message.received', { serverId: server, topic: 'temp/+' }],
        ['hot', 'processing.if', { path: 'payload.t', comparisonOperator: '>', comparisonValue: '40' }],
        [
          'call',
          'output.http.sendRequest',
          {
            url: 'http://me:pw@10.0.0.5/hot',
            method: 'POST',
            body: '{{json payload}}',
            headers: { 'X-Token': 'geheim' },
          },
        ],
        ['thing', 'plugin.third-party.node', { x: 1 }],
      ],
      [
        ['msg', 'hot'],
        ['hot', 'call', 'output-true'],
        ['call', 'thing'],
      ],
      false,
    );
    const global = await addFlow('Everywhere', null, [
      ['g', 'input.resource.usage.stopped'],
      ['h', 'output.http.sendRequest', { url: 'http://10.0.0.5/{{user.id}}', method: 'GET' }],
    ]);
    const untouched = await addFlow('Idle', saw, [['b', 'input.button', { label: 'Go' }]]);
    const before = await q(
      `SELECT "id", "positionX", "positionY", "resourceId", "flowId" FROM "resource_flow_node" WHERE "id" <> 'thing' ORDER BY "id"`,
    );

    await migrate();

    // One device for what is sent over HTTP and one for MQTT, each of one kind.
    expect((await devices()).map(({ name }) => name)).toEqual(['Everywhere', 'Laser (HTTP)', 'Laser (MQTT)']);
    const [, laserHttp, laserDevice] = await devices();
    const kindsOf = (device: { definition: Row }) => [
      ...new Set((device.definition.connections as Row[]).map(({ kind }) => kind)),
    ];
    expect((await devices()).map(kindsOf)).toEqual([['http'], ['http'], ['mqtt']]);
    for (const { type, data } of await q<{ type: ResourceFlowNodeType; data: Row }>(
      `SELECT "type", "data" FROM "resource_flow_node"`,
    ))
      expect(getNodeDataSchema(type).safeParse(data).error).toBeUndefined();

    expect(await nodesOf(power)).toEqual([
      { id: 'on', type: 'input.resource.usage.started', data: {} },
      {
        id: 'send',
        type: 'output.device.control',
        data: {
          provider: 'custom',
          deviceId: laserDevice.id,
          parts: ['main'],
          action: 'Publish_ON_to_cmnd_resource_name_Power',
          arg_resource_name: '{{resource.name}}',
          label: 'device',
          failureBehavior: 'failure-output',
        },
      },
      {
        id: 'check',
        type: 'processing.if',
        data: { path: 'device.data.payload.POWER', comparisonOperator: '=', comparisonValue: 'ON' },
      },
      expect.objectContaining({ id: 'lock', type: 'output.device.control' }),
    ]);
    expect((await nodesOf(sensor)).map(({ id }) => id)).toEqual(['msg', 'hot', 'call']);
    expect(await q(`SELECT "id" FROM "resource_flow_edge" WHERE "flowId" = $1 ORDER BY "id"`, [sensor])).toEqual([
      { id: 'hot-call' },
      { id: 'msg-hot' },
    ]);
    expect(await nodesOf(untouched)).toEqual([{ id: 'b', type: 'input.button', data: { label: 'Go' } }]);
    expect((await nodesOf(global))[1].data.arg_user_id).toBe('{{user.id}}');
    expect(
      await q(`SELECT "id", "positionX", "positionY", "resourceId", "flowId" FROM "resource_flow_node" ORDER BY "id"`),
    ).toEqual(before);
    expect(await q(`SELECT "enabled", "stopped" FROM "flow" WHERE "id" = $1`, [sensor])).toEqual([
      { enabled: false, stopped: null },
    ]);

    const http = (laserHttp.definition.connections as Row[]).find(({ kind }) => kind === 'http') as {
      login: { username: string; password: string };
      headers: { value: string }[];
    };
    expect(encryption.decrypt(http.login.password)).toBe('pw');
    expect(encryption.decrypt(http.headers[0].value)).toBe('geheim');
    expect(JSON.stringify([await devices(), await q(`SELECT * FROM "resource_flow_node"`), logs])).not.toMatch(
      /geheim|me:pw/,
    );
    expect(logs).toEqual([
      `Flow "Power" (ID ${power}, resource "Laser") was converted to devices`,
      `Flow "Sensor" (ID ${sensor}, resource "Laser") changed: 1 plugin node(s) were removed (plugin.third-party.node)`,
      `Flow "Sensor" (ID ${sensor}, resource "Laser") was converted to devices`,
      `Flow "Everywhere" (ID ${global}, global) was converted to devices`,
    ]);
  });

  it('stops only the flow it cannot convert, and keeps it exactly as it was', async () => {
    const server = await addServer();
    const laser = await addResource('Laser');
    const nodes: [string, string, object?][] = [
      ['in', 'link.in', { name: ' Start ' }],
      ['ok', 'output.mqtt.sendMessage', { serverId: server, topic: 'a', payload: 'ON' }],
      ['bad', 'output.http.sendRequest', { url: 'http://me:pw@h/x', method: 'POST', body: '{{json this}}' }],
      ['plug', 'plugin.third-party.node', { secret: 'geheim' }],
    ];
    const bad = await addFlow(
      'Bad',
      laser,
      nodes,
      [
        ['in', 'ok'],
        ['ok', 'bad'],
      ],
      false,
    );
    const good = await addFlow(
      'Good',
      laser,
      [
        ['t', 'input.button'],
        ['s', 'output.mqtt.sendMessage', { serverId: server, topic: 'b' }],
        ['l', 'link.out', { mode: 'fixed', targets: [{ flowId: bad, nodeId: 'in' }] }],
      ],
      [
        ['t', 's'],
        ['s', 'l'],
      ],
    );

    await migrate();

    const stopped = await stoppedOf(bad);
    expect(stopped?.problems).toEqual([
      {
        nodeId: 'bad',
        nodeName: null,
        nodeType: 'output.http.sendRequest',
        field: 'body',
        expression: 'this',
        code: 'dynamic_template',
        details: { name: 'this' },
      },
    ]);
    expect(stopped?.receivers).toEqual([{ nodeId: 'in', name: 'Start' }]);
    // The device it would use now, so nobody deletes it as unused. `bad` has an action, too.
    const [http, mqtt] = await devices();
    const uses = { provider: 'custom', parts: ['main'], label: expect.any(String) };
    const type = 'output.device.control';
    expect(stopped?.deviceNodes).toEqual([
      { nodeId: 'ok', type, data: { ...uses, deviceId: mqtt.id, action: 'Publish_ON_to_a' } },
      { nodeId: 'bad', type, data: { ...uses, deviceId: http.id, action: 'POST_h_x' } },
    ]);
    expect(JSON.parse(encryption.decrypt(stopped?.canvas ?? ''))).toEqual({
      nodes: nodes.map(([id, type, data], index) => ({ id, type, data, position: { x: index * 100, y: 1.5 } })),
      edges: [
        { id: 'in-ok', source: 'in', sourceHandle: null, target: 'ok', targetHandle: 'input' },
        { id: 'ok-bad', source: 'ok', sourceHandle: null, target: 'bad', targetHandle: 'input' },
      ],
    });
    expect(await nodesOf(bad)).toEqual([]);
    expect(await q(`SELECT 1 FROM "resource_flow_edge" WHERE "flowId" = $1`, [bad])).toEqual([]);
    expect(await q(`SELECT "enabled" FROM "flow" WHERE "id" = $1`, [bad])).toEqual([{ enabled: false }]);
    expect((await nodesOf(good))[1].type).toBe('output.device.control');
    // Its actions exist, so a repaired flow can use them.
    expect(http.definition.actions).toHaveLength(1);
    expect(mqtt.definition.actions).toHaveLength(2);
    expect(logs[0]).toBe(
      `Flow "Bad" (ID ${bad}, resource "Laser") could not be converted and is stopped until it is repaired (bad: dynamic_template)`,
    );
    expect(JSON.stringify([stopped, logs])).not.toMatch(/geheim|me:pw/);
  });

  it('lets a stopped flow be repaired with a pasted answer, also from an old flow file', async () => {
    const server = await addServer();
    const laser = await addResource('Laser');
    const flowId = await addFlow(
      'Cooling',
      laser,
      [
        ['in', 'input.button', { label: 'Cool' }],
        ['fan', 'output.mqtt.sendMessage', { serverId: server, topic: 'fan/set', payload: 'ON' }],
        ['tell', 'output.http.sendRequest', { url: 'http://me:geheim@h/x', method: 'POST', body: '{{json this}}' }],
      ],
      [
        ['in', 'fan'],
        ['fan', 'tell'],
      ],
    );
    await migrate();
    // The repair works on what the installation looks like after all updates: devices of their kinds.
    const runner = source.createQueryRunner();
    await new HttpAndMqttDeviceTables1797600000000().up(runner);
    // The flow entity reads the edit-lease columns.
    await new FlowEditLease1798000000000().up(runner);
    // The resource entity reads what a failed end does.
    await new FailedSessionEnd1798600000000().up(runner);
    await runner.release();
    const finalDevices = async (kind: 'http' | 'mqtt') =>
      (
        await q<{ id: string; name: string; definition: Row }>(
          `SELECT "id", "name", "definition" FROM "${kind}_device" ORDER BY "name"`,
        )
      ).map((device) => ({ ...device, kind }));

    const custom = new CustomDeviceRig();
    const rig = new DeviceFlowRig();
    try {
      const [[httpDevice], [mqttDevice]] = [await finalDevices('http'), await finalDevices('mqtt')];
      for (const { kind, id, name, definition } of [httpDevice, mqttDevice])
        await (kind === 'http' ? custom.httpStore : custom.mqttStore).create(id, { name, definition } as never);
      rig.offer('http', custom.http);
      rig.offer('mqtt', custom.mqtt);
      const audit = { record: jest.fn() };
      const graph = new TypeOrmFlowGraphStore(source, unitOfWorkFor(source), audit as never);
      const directory = new TypeOrmFlowResourceDirectory(source);
      const rules = new ResourceFlowsService(graph, directory, rig.schemas);
      const flows = new NamedFlowsService(
        graph,
        rules,
        audit as never,
        directory,
        new EventEmitter2(),
        encryption,
        noFlowEditSessions(),
      );
      const repairs = new FlowRepairService(flows, rules, graph, encryption, rig.registry);
      const validator = new FlowDocumentValidatorService(rules, rig.registry);
      const owner = flowsOfResource(laser);
      const validate = (document: string) =>
        validator.validate(document, { owner, flowId, canSeeResource: async () => true });

      const repair = await repairs.get(owner, flowId);
      expect(repair.problems).toMatchObject([{ nodeId: 'tell', code: 'dynamic_template' }]);
      const old = JSON.parse(repair.document) as { nodes: Row[]; edges: Row[] };

      // The same flow as a file of the earlier version: nothing converts it, and each node says what to use.
      const { problems } = await validate(JSON.stringify({ version: 1, ...old }));
      expect(problems.map(({ nodeId, code }) => [nodeId, code])).toEqual([
        [null, 'old_file_version'],
        ['fan', 'old_node_type'],
        ['tell', 'old_node_type'],
      ]);

      const prompt = await repairs.prompt(owner, { ...repair, description: 'Cool the laser' });
      expect(prompt).not.toContain('geheim');
      type Action = { key: string; arguments?: { key: string }[] };
      const used = { fan: mqttDevice, tell: httpDevice } as const;
      const actionsOf = (device: { definition: Row }) => device.definition.actions as Action[];
      const actions = [...actionsOf(mqttDevice), ...actionsOf(httpDevice)];
      expect(actions).toHaveLength(2);
      const data = (nodeId: 'fan' | 'tell', label: string) => ({
        provider: used[nodeId].kind,
        deviceId: used[nodeId].id,
        parts: ['main'],
        action: actionsOf(used[nodeId])[0].key,
        label,
      });
      for (const { key } of actions) expect(prompt).toContain(`"key":"${key}"`);

      const answer = {
        version: 2,
        nodes: old.nodes.map((node) =>
          node.id === 'in'
            ? node
            : {
                ...node,
                type: 'output.device.control',
                data: data(node.id as 'fan' | 'tell', `${node.id}`),
              },
        ),
        edges: old.edges,
      };
      const withArguments = (nodes: Row[]) =>
        nodes.map((node) => {
          const action = actions.find(({ key }) => key === (node.data as Row).action);
          const given = (action?.arguments ?? []).map(({ key }) => [`arg_${key}`, '{{json fan.outcome}}']);
          return { ...node, data: { ...(node.data as Row), ...Object.fromEntries(given) } };
        });
      const pasted = `Sure!\n\`\`\`json\n${JSON.stringify({ ...answer, nodes: withArguments(answer.nodes) })}\n\`\`\``;
      const validated = await validate(pasted);
      expect(validated.problems).toEqual([]);
      expect(await stoppedOf(flowId)).not.toBeNull();

      const actor = { id: 1, authenticationMethod: 'session' } as const;
      const canvas = validated.canvas as never as ResourceFlowSaveDto;
      // An editor that still shows the flow as it was must not delete the old canvas.
      await expect(flows.saveCanvas(owner, flowId, canvas, actor)).rejects.toThrow('waits for its repair');
      expect(await stoppedOf(flowId)).not.toBeNull();
      await flows.saveCanvas(owner, flowId, { ...canvas, repairsStoppedFlow: true }, actor);
      expect(await stoppedOf(flowId)).toBeNull();
      expect((await nodesOf(flowId)).map(({ id, type }) => [id, type])).toEqual([
        ['in', 'input.button'],
        ['fan', 'output.device.control'],
        ['tell', 'output.device.control'],
      ]);
      expect((await flows.get(owner, flowId)).stopped).toBeNull();
      await expect(repairs.get(owner, flowId)).rejects.toThrow('is not stopped');
    } finally {
      await rig.stop();
      custom.stop();
    }
  });

  it('changes nothing when the key for login data is missing', async () => {
    const laser = await addResource('Laser');
    await addFlow('Call', laser, [
      ['c', 'output.http.sendRequest', { url: 'http://h', method: 'GET', headers: { 'X-Key': 'k' } }],
    ]);
    delete process.env.AUTH_SESSION_SECRET;

    await expect(migrate()).rejects.toThrow('AUTH_SESSION_SECRET is missing');

    expect(await q(`SELECT "type" FROM "resource_flow_node"`)).toEqual([{ type: 'output.http.sendRequest' }]);
    expect(await q(`SELECT to_regclass('custom_device') AS "table"`)).toEqual([{ table: null }]);
  });

  it('needs no key without login data, works on an empty database and cannot be undone', async () => {
    delete process.env.AUTH_SESSION_SECRET;
    await migrate();
    expect(await devices()).toEqual([]);
    expect(logs).toEqual([]);
    await expect(new DevicesInCore1797200000000().down()).rejects.toThrow('Restore the database backup');
  });

  it('runs once as part of all migrations, also for an installation that comes from SQLite', async () => {
    const storage = await mkdtemp(join(tmpdir(), 'attraccess-devices-'));
    const saved = process.env.STORAGE_ROOT;
    process.env.STORAGE_ROOT = storage;
    let imported: DataSource | undefined;
    try {
      const file = join(storage, 'attraccess.sqlite');
      await copyMigratedSqlite(file);
      const old = createSqliteSource(file);
      await old.initialize();
      await old.query(`INSERT INTO resource (id, name, type) VALUES (1, 'Laser', 'machine')`);
      await old.query(`INSERT INTO mqtt_server (id, name, host, port) VALUES (3, 'Broker', 'localhost', 1883)`);
      await old.query(
        `INSERT INTO resource_flow_node (id, type, data, resourceId, positionX, positionY) VALUES
         ('t', 'input.mqtt.message.received', '{"serverId":3,"topic":"a/b"}', 1, 0, 0),
         ('s', 'processing.error', '{"message":"{{payload}}"}', 1, 0, 0)`,
      );
      await old.query(`INSERT INTO resource_flow_edge (id, source, target, resourceId) VALUES ('e', 't', 's', 1)`);
      await old.destroy();

      imported = await createTestDataSource({ empty: true, migrations: postgresMigrations });
      await imported.runMigrations();
      expect(await imported.runMigrations()).toEqual([]);

      expect(await imported.query(`SELECT "name" FROM "mqtt_device"`)).toEqual([{ name: 'Laser' }]);
      expect(await imported.query(`SELECT "data" FROM "resource_flow_node" WHERE "id" = 's'`)).toEqual([
        { data: { message: '{{device.data.payload}}' } },
      ]);
    } finally {
      if (saved === undefined) delete process.env.STORAGE_ROOT;
      else process.env.STORAGE_ROOT = saved;
      await closeTestDataSource(imported);
      await rm(storage, { recursive: true, force: true });
    }
  });
});

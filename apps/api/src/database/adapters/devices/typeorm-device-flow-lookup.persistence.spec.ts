import { Flow, Resource, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmDeviceFlowLookup } from './typeorm-device-flow-lookup';

describe('TypeOrmDeviceFlowLookup (PostgreSQL)', () => {
  let source: DataSource;
  let lookup: TypeOrmDeviceFlowLookup;
  let laserId: number;
  let laserFlowId: number;

  const { OUTPUT_DEVICE_CONTROL: control, INPUT_DEVICE_EVENT: event, INPUT_BUTTON: button } = ResourceFlowNodeType;

  beforeAll(async () => {
    source = await createTestDataSource();
    const nodes = source.getRepository(ResourceFlowNode);
    const flows = source.getRepository(Flow);
    lookup = new TypeOrmDeviceFlowLookup(nodes, flows);
    const resources = source.getRepository(Resource);
    const [laser, drill] = await resources.save([
      resources.create({ name: 'Laser', type: ResourceType.Machine }),
      resources.create({ name: 'Drill', type: ResourceType.Machine }),
    ]);
    const flow = (name: string, resourceId: number | null, enabled = true) =>
      flows.save(flows.create({ name, enabled, scope: resourceId === null ? 'global' : 'resource', resourceId }));
    const on = await flow('Main flow', laser.id);
    const off = await flow('Switched off', laser.id, false);
    const other = await flow('Main flow', drill.id);
    const global = await flow('Everywhere', null);
    [laserId, laserFlowId] = [laser.id, on.id];
    const node = (id: string, { id: flowId, resourceId }: Flow, type: ResourceFlowNodeType, data: object | null) =>
      ({ id, type, flowId, resourceId, position: { x: 0, y: 0 }, data }) as ResourceFlowNode;
    await nodes.save([
      node('lock', on, control, { provider: 'companion', deviceId: '7', action: 'lock' }),
      node('idle', off, event, { provider: 'companion', deviceId: '7' }),
      node('drill', other, control, { provider: 'companion', deviceId: '8' }),
      node('global', global, control, { provider: 'companion', deviceId: '7' }),
      node('plug', on, control, { provider: 'http', deviceId: '7' }),
      node('new', on, event, null),
      // Not a device node, whatever its data says.
      node('button', on, button, { provider: 'companion', deviceId: '7' }),
    ]);
  });

  afterAll(() => closeTestDataSource(source));

  const ids = async (query: Parameters<TypeOrmDeviceFlowLookup['findDeviceNodes']>[0]) =>
    (await lookup.findDeviceNodes(query)).map(({ id }) => id);

  it('finds the nodes of one device in every flow, switched off and global ones included', async () => {
    expect(await ids({ provider: 'companion', deviceId: '7' })).toEqual(['lock', 'idle', 'global']);
    expect(await ids({ provider: 'companion', deviceId: '9' })).toEqual([]);
  });

  it("finds the device nodes of a resource's own flows only", async () => {
    expect(await ids({ resourceId: laserId })).toEqual(['lock', 'new', 'plug', 'idle']);
  });

  it('finds the device nodes of all flows', async () => {
    expect(await ids({})).toEqual(['lock', 'new', 'plug', 'idle', 'drill', 'global']);
  });

  it('says which flow a node is in', async () => {
    const nodes = await lookup.findDeviceNodes({ provider: 'companion', deviceId: '7' });
    expect(nodes[0]).toEqual({
      id: 'lock',
      type: control,
      data: { provider: 'companion', deviceId: '7', action: 'lock' },
      flow: {
        id: laserFlowId,
        name: 'Main flow',
        enabled: true,
        stopped: false,
        scope: 'resource',
        resourceId: laserId,
        resourceName: 'Laser',
      },
    });
    expect(nodes[1].flow).toMatchObject({ name: 'Switched off', enabled: false });
    expect(nodes[2].flow).toMatchObject({ scope: 'global', resourceId: null, resourceName: null });
    const [unset] = (await lookup.findDeviceNodes({ resourceId: laserId })).filter(({ id }) => id === 'new');
    expect(unset.data).toEqual({});
  });

  it('finds what a stopped flow used, until it is repaired', async () => {
    const flows = source.getRepository(Flow);
    const data = { provider: 'companion', deviceId: '7', parts: ['main'], action: 'lock' };
    const stopped = { stoppedAt: '2026-12-01T10:00:00.000Z', canvas: '', problems: [], receivers: [] };
    const { id } = await flows.save(
      flows.create({
        name: 'Night',
        scope: 'resource',
        resourceId: laserId,
        stopped: { ...stopped, deviceNodes: [{ nodeId: 'old', type: control, data }] },
      }),
    );
    const query = { provider: 'companion', deviceId: '7' };
    const logged = jest.spyOn(source.logger, 'logQuery');
    expect((await lookup.findDeviceNodes(query)).at(-1)).toMatchObject({
      id: 'old',
      type: control,
      data,
      flow: { id, name: 'Night', stopped: true, resourceName: 'Laser' },
    });
    // The old canvas can be large, so it stays in the database.
    const sql = logged.mock.calls.map(([query]) => query).filter((query) => query.includes('"stopped"'));
    expect(sql).not.toHaveLength(0);
    for (const query of sql) expect(query).not.toMatch(/"stopped"(?! (->|IS NOT NULL|- 'canvas'))/);
    logged.mockRestore();
    expect(await ids({ resourceId: laserId })).toContain('old');
    expect(await ids({ provider: 'companion', deviceId: '8' })).toEqual(['drill']);

    await flows.update({ id }, { stopped: null });
    expect(await ids(query)).not.toContain('old');
    await flows.delete({ id });
  });

  it('leaves out the flows of a deleted resource, stopped ones included', async () => {
    const resources = source.getRepository(Resource);
    const flows = source.getRepository(Flow);
    const saw = await resources.save(resources.create({ name: 'Saw', type: ResourceType.Machine }));
    const data = { provider: 'companion', deviceId: '10' };
    const owned = { scope: 'resource' as const, resourceId: saw.id };
    const flow = await flows.save(flows.create({ name: 'Main flow', ...owned }));
    const deviceNodes = [{ nodeId: 'saw-old', type: control, data }];
    const stopped = { stoppedAt: '2026-12-01T10:00:00.000Z', canvas: '', problems: [], receivers: [], deviceNodes };
    await flows.save(flows.create({ name: 'Night', ...owned, stopped }));
    await source
      .getRepository(ResourceFlowNode)
      .save({ id: 'saw', type: control, flowId: flow.id, resourceId: saw.id, position: { x: 0, y: 0 }, data });
    expect(await ids(data)).toEqual(['saw', 'saw-old']);

    await resources.softDelete(saw.id);
    expect(await ids(data)).toEqual([]);
  });
});

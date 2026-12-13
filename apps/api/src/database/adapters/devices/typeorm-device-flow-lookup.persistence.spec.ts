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
    lookup = new TypeOrmDeviceFlowLookup(nodes);
    const resources = source.getRepository(Resource);
    const flows = source.getRepository(Flow);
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
      node('plug', on, control, { provider: 'custom', deviceId: '7' }),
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
});

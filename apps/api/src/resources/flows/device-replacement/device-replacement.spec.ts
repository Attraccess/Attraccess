import { ResourceHealthStatus } from '@attraccess/application-models';
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { DeviceLookupService } from '../../../devices/directory/device-lookup.service';
import { replacedKeys } from '../../../devices/model/replaced';
import { DeviceProviderRegistry } from '../../../devices/provider-registry.service';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { DeviceReplacementService } from './device-replacement.service';
import { control, device, part, ref, setOn, shelly, zigbee } from './replacement.test-fixture';

describe('a replaced device', () => {
  const entry = (provider: string, description: DeviceDescription) => ({
    device: { provider, deviceId: description.id },
    description,
  });

  it('is left out only while the other one is there', () => {
    expect([...replacedKeys([entry('shelly', shelly), entry('zigbee2mqtt', zigbee)])]).toEqual(['["shelly","AABB"]']);
    expect(replacedKeys([entry('shelly', shelly)]).size).toBe(0);
  });
});

type Node = { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> };
type Fault = { id: number; identifier: string; status: string; reason: string | null; lastReportedAt: Date };

const HIDDEN = 11;
const to = { provider: 'zigbee2mqtt', deviceId: '0x1' };
const node = (data: object, type = 'output.device.control', id = 'n1'): Node => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { ...data },
});
const flowOf = (id: number, resourceId: number | null, more: { enabled?: boolean; stopped?: boolean } = {}) => ({
  id,
  name: `Flow ${id}`,
  enabled: true,
  stopped: false,
  scope: resourceId === null ? ('global' as const) : ('resource' as const),
  resourceId,
  resourceName: resourceId === null ? null : `Resource ${resourceId}`,
  ...more,
});
const viewer = { id: 1, effectivePermissions: new Set<string>(), username: 'admin' } as never;

/** The service with its real lookup of devices; flows, health and sessions are kept in memory. */
function rigOf(flows: { flow: ReturnType<typeof flowOf>; nodes: Node[] }[]) {
  const registry = new DeviceProviderRegistry();
  const providers = { shelly: new FakeDeviceProvider(shelly), zigbee2mqtt: new FakeDeviceProvider(zigbee) };
  const registrations = Object.entries(providers).map(([key, provider]) => {
    const registration = registry.register(key, provider);
    registration.setReady(true);
    return registration;
  });
  const faults = new Map<number, Fault[]>();
  const [edited, inUse] = [new Set<number>(), new Set<number>()];
  const edges: object[] = [];
  const names = (data: Node['data'], provider?: string, deviceId?: string) =>
    data.provider === provider && data.deviceId === deviceId;
  const rewrite = jest.fn(
    async (
      _owner: unknown,
      flowId: number,
      _expected: unknown,
      next: { nodes: Node[] },
      _actor: unknown,
      assertMayWrite: (scope: unknown) => Promise<void>,
    ) => {
      await assertMayWrite('the transaction');
      const found = flows.find(({ flow }) => flow.id === flowId);
      if (!found) throw new NotFoundException();
      found.nodes = next.nodes;
    },
  );
  const health = {
    listForResource: jest.fn(async (resourceId: number) => [...(faults.get(resourceId) ?? [])]),
    reportHealth: jest.fn(async ({ resourceId, ...entry }: { resourceId: number } & Omit<Fault, 'id'>) => {
      faults.set(resourceId, [...(faults.get(resourceId) ?? []), { ...entry, id: 99 }]);
    }),
    clearEntry: jest.fn(async (resourceId: number, entryId: number) => {
      faults.set(
        resourceId,
        (faults.get(resourceId) ?? []).filter(({ id }) => id !== entryId),
      );
    }),
  };
  const sessions = { countActiveSessions: jest.fn(async (id: number, _scope?: unknown) => (inUse.has(id) ? 1 : 0)) };
  const leases = { read: jest.fn(async (id: number, _now: Date, _scope?: unknown) => (edited.has(id) ? {} : null)) };
  const canSee = jest.fn(async (_viewer: unknown, resourceId: number) => resourceId !== HIDDEN);
  const interruptions = { takeOver: jest.fn(async () => undefined) };
  const service = new DeviceReplacementService(
    new DeviceLookupService(registry),
    { rewriteCanvas: rewrite } as never,
    { canSee } as never,
    health as never,
    { record: async () => null } as never,
    {
      findDeviceNodes: async (query: { provider: string; deviceId: string; resourceId?: number }) =>
        flows
          .filter(({ flow }) => query.resourceId === undefined || flow.resourceId === query.resourceId)
          .flatMap(({ flow, nodes }) =>
            nodes.filter(({ data }) => names(data, query.provider, query.deviceId)).map((one) => ({ ...one, flow })),
          ),
    } as never,
    {
      loadCanvas: async (id: number) => ({ nodes: flows.find(({ flow }) => flow.id === id)?.nodes ?? [], edges }),
      loadEnabledResourceCanvases: async (resourceId: number) =>
        flows
          .filter(({ flow }) => flow.resourceId === resourceId && flow.enabled)
          .map(({ flow, nodes }) => ({ flow, canvas: { nodes, edges: [] } })),
    } as never,
    leases as never,
    sessions as never,
    interruptions as never,
  );
  const fault = (resourceId: number, status = ResourceHealthStatus.UNHEALTHY) =>
    faults.set(resourceId, [
      {
        id: resourceId * 10,
        identifier: 'device:shelly:AABB',
        status,
        reason: 'The kiln is away',
        lastReportedAt: new Date(0),
      },
    ]);
  const entries = (resourceId: number) =>
    (faults.get(resourceId) ?? []).map(({ identifier, status, reason }) => ({ identifier, status, reason }));
  return {
    service,
    edges,
    flows,
    providers,
    registrations,
    edited,
    inUse,
    rewrite,
    health,
    sessions,
    leases,
    canSee,
    fault,
    entries,
    interruptions,
  };
}

describe('replacing a device in flows', () => {
  const standard = () => {
    const rig = rigOf([
      { flow: flowOf(1, 7), nodes: [node(control)] },
      { flow: flowOf(2, 8), nodes: [node(control)] },
      { flow: flowOf(3, 9), nodes: [node(control)] },
      { flow: flowOf(4, null), nodes: [node({ ...control, parts: ['switch:9'] })] },
      { flow: flowOf(5, 10, { stopped: true }), nodes: [node(control)] },
      { flow: flowOf(6, HIDDEN), nodes: [node(control)] },
    ]);
    rig.edited.add(2);
    rig.inUse.add(9);
    return rig;
  };
  const outcome = (report: { flows: { flowId: number; status: string; conflicts: { code: string }[] }[] }) =>
    report.flows.map(({ flowId, status, conflicts }) => [flowId, status, ...conflicts.map(({ code }) => code)]);

  beforeEach(() => {
    for (const level of ['warn', 'error'] as const) jest.spyOn(Logger.prototype, level).mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it('changes what can be changed and says why the rest stays', async () => {
    const { service, rewrite } = standard();
    const report = await service.apply(ref, {}, viewer);

    expect(outcome(report)).toEqual([
      [1, 'converted'],
      [2, 'conflict', 'being_edited'],
      [3, 'conflict', 'session_running'],
      [4, 'conflict', 'part_unknown'],
      [5, 'conflict', 'stopped'],
    ]);
    // The flow of a resource the person may not see is changed too, but only counted.
    expect(report.hidden).toEqual({ converted: 1, conflicts: 0 });
    expect(rewrite.mock.calls.map(([, flowId]) => flowId)).toEqual([1, 6]);
    expect(rewrite.mock.calls[0][3].nodes[0].data).toMatchObject({ provider: 'zigbee2mqtt', parts: ['main'] });
  });

  it('says of every flow whether it is on and whether it is stopped', async () => {
    const { service } = rigOf([
      { flow: flowOf(1, 7, { enabled: false }), nodes: [node(control)] },
      { flow: flowOf(2, 8, { stopped: true }), nodes: [node(control)] },
    ]);
    expect((await service.preview(ref, {}, viewer)).flows).toEqual([
      expect.objectContaining({ flowId: 1, enabled: false, stopped: false, resourceName: 'Resource 7' }),
      expect.objectContaining({ flowId: 2, enabled: true, stopped: true }),
    ]);
  });

  it('counts the flows that only have to wait, also hidden ones', async () => {
    const { service, inUse, rewrite } = standard();
    inUse.add(HIDDEN);
    rewrite.mockRejectedValueOnce(new ConflictException());
    const report = await service.apply(ref, {}, viewer);
    expect(report.hidden).toEqual({ converted: 0, conflicts: 1 });
    // Changed, edited, in use and hidden; not the one with an unknown part, nor the stopped one.
    expect(report.waiting).toBe(4);
  });

  it('writes the flow with its connections, positions and other steps, in the name of who asked', async () => {
    const other = { ...node({}, 'output.log'), id: 'log' };
    const { service, rewrite, edges } = rigOf([{ flow: flowOf(1, 7), nodes: [node(control), other] }]);
    edges.push({ id: 'e', source: 'n', target: 'log' });
    await service.apply(ref, {}, viewer);
    const [owner, flowId, expected, next, actor] = rewrite.mock.calls[0];
    expect([owner, flowId]).toEqual([expect.objectContaining({ resourceId: 7 }), 1]);
    expect(expected).toMatchObject({ nodes: [{ data: control }, other], edges });
    expect(next).toEqual({
      nodes: [{ ...node(control), data: expect.objectContaining({ deviceId: '0x1' }) }, other],
      edges,
    });
    expect(actor).toMatchObject({ id: 1 });
  });

  it('hands the setting for the time after an interruption over with the first flow, not in a preview', async () => {
    const { service, interruptions, inUse } = rigOf([{ flow: flowOf(1, 7), nodes: [node(control)] }]);
    await service.preview(ref, {}, viewer);
    expect(interruptions.takeOver).not.toHaveBeenCalled();
    const { to } = await service.apply(ref, {}, viewer);
    expect(interruptions.takeOver).toHaveBeenCalledWith(ref, to, expect.anything());
    interruptions.takeOver.mockClear();
    inUse.add(7);
    await service.apply(ref, {}, viewer);
    expect(interruptions.takeOver).not.toHaveBeenCalled();
  });

  it('writes nothing in a preview', async () => {
    const { service, rewrite } = standard();
    const report = await service.preview(ref, {}, viewer);
    expect(report.flows[0].status).toBe('convertible');
    expect(rewrite).not.toHaveBeenCalled();
  });

  it('leaves a flow as it is when only one of its nodes cannot be converted', async () => {
    const { service, rewrite } = rigOf([
      { flow: flowOf(1, 7), nodes: [node(control), node({ ...control, parts: ['switch:9'] }, undefined, 'n2')] },
    ]);
    const report = await service.apply(ref, {}, viewer);
    expect(outcome(report)).toEqual([[1, 'conflict', 'part_unknown']]);
    expect(report.flows[0].conflicts[0].nodeId).toBe('n2');
    expect(rewrite).not.toHaveBeenCalled();
  });

  it('keeps a flow that changed while it was converted, and says when it was deleted', async () => {
    const { service, rewrite } = standard();
    rewrite.mockRejectedValueOnce(new ConflictException());
    rewrite.mockRejectedValueOnce(new NotFoundException());
    const report = await service.apply(ref, {}, viewer);
    expect(outcome(report)[0]).toEqual([1, 'conflict', 'changed']);
    expect(report.hidden).toEqual({ converted: 0, conflicts: 1 });
    const again = standard();
    again.rewrite.mockRejectedValueOnce(new NotFoundException());
    expect(outcome(await again.service.apply(ref, {}, viewer))[0]).toEqual([1, 'conflict', 'deleted']);
  });

  it('goes on with the other flows when one fails unexpectedly, and logs why', async () => {
    const { service, rewrite } = standard();
    rewrite.mockRejectedValueOnce(new Error('the database is away'));
    const report = await service.apply(ref, {}, viewer);
    expect(outcome(report)[0]).toEqual([1, 'conflict', 'failed']);
    expect(report.flows[0].conflicts[0].text).toEqual({ en: expect.any(String), de: expect.any(String) });
    expect(report.hidden.converted).toBe(1);
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      expect.stringContaining('Flow 1'),
      expect.stringContaining('the database is away'),
    );
  });

  it('only counts a flow when nobody can say whether its resource is visible', async () => {
    const { service, canSee } = standard();
    canSee.mockRejectedValueOnce(new Error('no answer'));
    const report = await service.apply(ref, {}, viewer);
    expect(report.flows.map(({ flowId }) => flowId)).toEqual([2, 3, 4, 5]);
    expect(report.hidden.converted).toBe(2);
  });

  it.each([
    ['a session', 'session_running', (rig: ReturnType<typeof rigOf>) => rig.inUse.add(7)],
    ['an edit', 'being_edited', (rig: ReturnType<typeof rigOf>) => rig.edited.add(1)],
  ])('notices %s that began after the first look, inside the transaction', async (_what, code, begin) => {
    const rig = rigOf([{ flow: flowOf(1, 7), nodes: [node(control)] }]);
    const write = rig.rewrite.getMockImplementation() as NonNullable<
      ReturnType<typeof rig.rewrite.getMockImplementation>
    >;
    rig.rewrite.mockImplementationOnce(async (...args) => {
      begin(rig);
      return write(...args);
    });
    expect(outcome(await rig.service.apply(ref, {}, viewer))).toEqual([[1, 'conflict', code]]);
    expect(rig.flows[0].nodes[0].data).toEqual(control);
    expect(rig.sessions.countActiveSessions).toHaveBeenLastCalledWith(7, 'the transaction');
    expect(rig.leases.read).toHaveBeenLastCalledWith(1, expect.any(Date), 'the transaction');
  });

  describe('the health of the resource', () => {
    const [away, back] = [ResourceHealthStatus.UNHEALTHY, ResourceHealthStatus.HEALTHY];
    const old = { identifier: 'device:shelly:AABB', status: away, reason: 'The kiln is away' };
    const moved = { ...old, identifier: 'device:zigbee2mqtt:0x1' };
    const rigWithFault = (...more: Parameters<typeof rigOf>[0]) => {
      const rig = rigOf([{ flow: flowOf(1, 7), nodes: [node(control)] }, ...more]);
      rig.fault(7);
      return rig;
    };

    it('forgets the old device when the new one is reachable', async () => {
      const { service, entries } = rigWithFault();
      await service.apply(ref, {}, viewer);
      expect(entries(7)).toEqual([]);
    });

    it.each(['unreachable', 'unknown', 'faulted'] as const)(
      'gives the fault to the new device while that one is %s',
      async (state) => {
        const { service, entries, providers } = rigWithFault();
        providers.zigbee2mqtt.health(state, null, '0x1');
        await service.apply(ref, {}, viewer);
        expect(entries(7)).toEqual([moved]);
      },
    );

    it('does not overwrite what the changed flow said about the new device meanwhile', async () => {
      const { service, entries, providers, health, rewrite } = rigWithFault();
      providers.zigbee2mqtt.health('unknown', null, '0x1');
      const write = rewrite.getMockImplementation() as (...args: unknown[]) => Promise<void>;
      rewrite.mockImplementationOnce(async (...args) => {
        await write(...args);
        const entry = { identifier: moved.identifier, status: back, reason: null, lastReportedAt: new Date() };
        await health.reportHealth({ resourceId: 7, ...entry });
      });
      await service.apply(ref, {}, viewer);
      expect(entries(7)).toEqual([{ ...moved, status: back, reason: null }]);
    });

    it('gives a new device no fault when the old one had none', async () => {
      const { service, entries, providers, fault } = rigWithFault();
      fault(7, back);
      providers.zigbee2mqtt.health('unreachable', null, '0x1');
      await service.apply(ref, {}, viewer);
      expect(entries(7)).toEqual([]);
    });

    it.each([
      ['cannot be converted', flowOf(2, 7), node({ ...control, parts: ['switch:9'] })],
      ['is stopped', flowOf(2, 7, { stopped: true }), node(control)],
      ['is off and cannot be converted', flowOf(2, 7, { enabled: false }), node({ ...control, parts: ['switch:9'] })],
      [
        'only reports it',
        flowOf(2, 7),
        node({ identifier: 'device:shelly:AABB', status: 'unhealthy' }, 'output.resource.health.set'),
      ],
    ])('keeps the entry of the old device while another flow %s', async (_why, flow, kept) => {
      const { service, entries } = rigWithFault({ flow, nodes: [kept] });
      const report = await service.apply(ref, {}, viewer);
      expect(report.flows[0].status).toBe('converted');
      expect(entries(7)).toEqual([old]);
    });

    it('loses no report when it cannot be changed', async () => {
      const { service, health } = rigWithFault();
      health.listForResource.mockRejectedValueOnce(new Error('the database is away'));
      expect(outcome(await service.apply(ref, {}, viewer))).toEqual([[1, 'converted']]);
      expect(Logger.prototype.error).toHaveBeenCalledWith(expect.stringContaining('resource 7'), expect.any(String));
    });
  });

  describe('the overview of a device page', () => {
    it('shows on either page what is still left to change', async () => {
      const { service } = standard();
      const overview = await service.overview(to, viewer);
      expect(overview.replaces).toEqual([{ ...ref, name: 'AABB', providerName: 'Fake' }]);
      expect(overview.replacedBy).toBeNull();
      expect(overview.pending).toHaveLength(1);
      expect(await service.overview(ref, viewer)).toMatchObject({
        replacedBy: { ...to, name: '0x1', providerName: 'Fake' },
        replaces: [],
        pending: [{ from: ref }],
      });
    });

    it('asks the providers once for several pages, until one reports a change', async () => {
      const { service, providers, registrations } = standard();
      const lists = Object.values(providers).map((provider) => jest.spyOn(provider, 'list'));
      await Promise.all([service.overview(to, viewer), service.overview(ref, viewer)]);
      await service.overview(to, viewer);
      expect(lists.map((list) => list.mock.calls.length)).toEqual([1, 1]);

      // Linked just now: the page opened next knows.
      const linked = { ...device('CC', [part('switch:0')]), replacedBy: { ...to } };
      providers.shelly.devices.set('CC', linked);
      registrations[0].changed();
      expect((await service.overview(to, viewer)).replaces.map(({ deviceId }) => deviceId)).toEqual(['AABB', 'CC']);
      expect(lists.map((list) => list.mock.calls.length)).toEqual([2, 1]);

      await service.apply(ref, {}, viewer);
      await service.overview(to, viewer);
      expect(lists.map((list) => list.mock.calls.length)).toEqual([3, 2]);
    });

    it('takes what stands for the device from the device itself, not from an older list', async () => {
      const { service, providers } = standard();
      await service.overview(ref, viewer);
      providers.shelly.devices.set('AABB', { ...shelly, replacedBy: undefined });
      expect((await service.overview(ref, viewer)).replacedBy).toBeNull();
      // A link that ended is no reason for an error on the other page, whose list still has it.
      await expect(service.overview(to, viewer)).resolves.toMatchObject({ pending: [] });
    });
  });

  it('turns the way back around, with the parts of the way there', async () => {
    const { service, flows, providers } = rigOf([
      { flow: flowOf(1, 7), nodes: [node({ ...control, ...to, parts: ['main', 'second'] })] },
    ]);
    const [main, second] = [part('main'), part('second', { actions: [setOn] })];
    providers.zigbee2mqtt.devices.set('0x1', device('0x1', [main, second]));
    providers.shelly.devices.set('AABB', {
      ...device('AABB', [part('switch:0'), part('switch:1')]),
      replacedBy: { ...to, parts: { 'switch:0': 'main', 'switch:1': 'second' } },
    });
    const report = await service.apply(to, { to: ref }, viewer);
    expect(report.to).toEqual(ref);
    expect(outcome(report)).toEqual([[1, 'converted']]);
    expect(flows[0].nodes[0].data).toMatchObject({ ...ref, parts: ['switch:0', 'switch:1'] });
  });
});

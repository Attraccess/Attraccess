// The `plugin.matter.control` node end to end against the fake sidecar: its schema from the manifest, its validation,
// and one command per selected part that continues on the worst outcome (D3), never sent twice for one run.
import type { ConnectionStatus } from '../client/connection';
import { SidecarTimeoutError } from '../client/errors';
import { createMatterHarness, endpoint, health, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import { flowCommandId, flowCorrelationId } from './command-id';
import { createMatterControlNode } from './control-node';
import { MATTER_CONTROL_NODE_TYPE } from './node-types';
import { MatterFlowControlService } from './control.service';

const ON_OFF = 0x0006;
const LEVEL = 0x0008;
const DOOR_LOCK = 0x0101;

function plugPart(endpointId: number, label: string) {
  const part = endpoint(endpointId, [ON_OFF, LEVEL], { label });
  part.clusters = part.clusters.map((cluster) => ({
    ...cluster,
    acceptedCommandIds: cluster.clusterId === ON_OFF ? [0, 1, 2] : [4],
  }));
  return part;
}

function lockPart(endpointId: number) {
  const part = endpoint(endpointId, [DOOR_LOCK], { label: 'Door' });
  part.deviceTypes = [{ deviceTypeId: 0x000a, revision: 3 }];
  part.clusters = [
    {
      clusterId: DOOR_LOCK,
      role: 'server',
      revision: 7,
      featureMap: 0,
      attributeIds: [0, 1, 2, 0x33],
      acceptedCommandIds: [0, 1],
    },
  ];
  return part;
}

type Invoke = { body: { requestId: string; endpointId: number; commandId: number } };
/** A run ID as the host makes it: not a UUID. */
const RUN = 'aB3-x_Y-9zQ';

type Option = { const: unknown };
type Field = { oneOf?: Option[]; items?: { oneOf: Option[] }; [key: string]: unknown };
type Schema = { properties: Record<string, Field>; required: string[] };
const constsOf = (options: Option[] | undefined) => (options ?? []).map((option) => option.const);

describe('Matter control flow node', () => {
  let h: MatterHarness;
  let service: MatterFlowControlService;
  /** On/Off per endpoint as the device holds it: the confirmation read answers with it. */
  let device: Map<number, boolean>;
  /** Endpoints whose device answers the invoke with a failure. */
  let failing: Set<number>;
  /** Endpoints whose invoke gets no answer in time. */
  let silent: Set<number>;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [
      node('5', { endpoints: [endpoint(0, [0x0028]), plugPart(1, 'Left'), plugPart(2, 'Right'), lockPart(3)] }),
    ];
    device = new Map([
      [1, false],
      [2, false],
    ]);
    failing = new Set();
    silent = new Set();
    h.fake.handlers['commands.invoke'] = (options) => {
      const { body } = options as unknown as Invoke;
      if (silent.has(body.endpointId)) throw new SidecarTimeoutError('late');
      if (failing.has(body.endpointId)) {
        return {
          requestId: body.requestId,
          outcome: 'failed',
          acceptedAt: null,
          reportedAt: null,
          failureCode: 'FAILURE',
        };
      }
      if (body.commandId === 1) device.set(body.endpointId, true);
      return { requestId: body.requestId, outcome: 'accepted', acceptedAt: new Date().toISOString(), reportedAt: null };
    };
    h.fake.handlers['attributes.read'] = ({ body }) => {
      const { endpointId } = body as { endpointId: number };
      return {
        fabricId: '4242',
        nodeId: '5',
        endpointId,
        observedAt: new Date().toISOString(),
        values: [{ clusterId: ON_OFF, attributeId: 0, value: device.get(endpointId) ?? false }],
      };
    };
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 20, readDeadlineMs: 1_000 };
    service = new MatterFlowControlService(h.reads, h.state, h.commands);
  });
  afterEach(() => h.close());

  const run = (data: Record<string, unknown>, flowRunId: string | undefined = RUN) =>
    service.execute({ id: 'node-1', data }, { before: true }, { flowRunId });

  it('offers the device, its controllable parts and the commands all chosen parts share', async () => {
    const schema = (await service.schema({}, 'editor')) as Schema;
    expect(schema.properties.nodeId.oneOf).toEqual([{ const: '5', title: 'Plug 5' }]);
    expect(schema.properties.endpointIds).toBeUndefined();

    const parts = (await service.schema({ nodeId: '5' }, 'editor')) as Schema;
    expect(constsOf(parts.properties.endpointIds.items?.oneOf)).toEqual([1, 2, 3]);

    const both = (await service.schema({ nodeId: '5', endpointIds: [1, 2] }, 'editor')) as Schema;
    expect(constsOf(both.properties.command.oneOf)).toEqual([
      'dimmable.moveToLevelWithOnOff',
      'onOff.on',
      'onOff.off',
      'onOff.toggle',
    ]);
    const mixed = (await service.schema({ nodeId: '5', endpointIds: [1, 3] }, 'editor')) as Schema;
    expect(mixed.properties.command.oneOf).toEqual([]);
  });

  it('offers the commands of a device with one part straight away, as that part is preselected', async () => {
    h.fake.nodes = [...h.fake.nodes, node('6', { endpoints: [endpoint(0, [0x0028]), plugPart(1, 'Only')] })];
    const schema = (await service.schema({ nodeId: '6' }, 'editor')) as Schema;
    expect(schema.properties.endpointIds).toMatchObject({ default: [1], items: { title: 'Part' } });
    // A part without its own label is named by what it is, in both languages.
    const unnamed = node('8', { endpoints: [endpoint(0, [0x0028]), lockPart(1)] });
    unnamed.endpoints[1].label = '';
    h.fake.nodes = [...h.fake.nodes, unnamed];
    const lock = (await service.schema({ nodeId: '8' }, 'editor')) as Schema;
    expect(lock.properties.endpointIds.items?.oneOf).toEqual([
      { const: 1, title: 'Door lock (1)', translations: { de: { title: 'Türschloss (1)' } } },
    ]);
    expect(constsOf(schema.properties.command.oneOf)).toContain('onOff.on');
  });

  it('says when a device has no part that takes commands', async () => {
    h.fake.nodes = [...h.fake.nodes, node('7', { endpoints: [endpoint(0, [0x0028]), endpoint(1, [0x0402])] })];
    const schema = (await service.schema({ nodeId: '7' }, 'editor')) as Schema;
    expect(schema.properties.endpointIds).toMatchObject({
      description: 'This device has no part that takes commands.',
      translations: { de: { description: 'Dieses Gerät hat kein Teil, das Befehle annimmt.' } },
    });
    expect(schema.properties.command).toBeUndefined();
  });

  it('generates the arguments of the chosen command and the profile warning from the manifest', async () => {
    const dimmer = (await service.schema(
      { nodeId: '5', endpointIds: [1], command: 'dimmable.moveToLevelWithOnOff' },
      'editor',
    )) as Schema;
    expect(dimmer.properties.arg_level).toMatchObject({
      type: 'integer',
      controlKind: 'slider',
      default: expect.any(Number),
    });
    expect(dimmer.required).toContain('arg_level');
    expect(dimmer.properties.warning).toMatchObject({ controlKind: 'notice', noticeStatus: 'info', readOnly: true });

    const lock = (await service.schema(
      { nodeId: '5', endpointIds: [3], command: 'doorLock.unlock' },
      'editor',
    )) as Schema;
    expect(lock.properties.warning).toMatchObject({
      noticeStatus: 'warning',
      title: 'Physical security',
      translations: { de: { title: 'Physische Sicherheit' } },
    });
    // No unbolting feature: Unbolt is not offered.
    const commands = (await service.schema({ nodeId: '5', endpointIds: [3] }, 'editor')) as Schema;
    expect(constsOf(commands.properties.command.oneOf)).toEqual(['doorLock.lock', 'doorLock.unlock']);
  });

  it('shows device, parts and command on the canvas without reading the parts', async () => {
    h.fake.requests.length = 0;
    const schema = (await service.schema({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' }, 'preview')) as {
      preview: { label: string; value: string; translations: { de: { value: string } } }[];
    };
    expect(schema.preview.map((row) => [row.label, row.value, row.translations.de.value])).toEqual([
      ['Device', 'Plug 5', 'Plug 5'],
      ['Parts', '1, 2', '1, 2'],
      ['Command', 'Switch (On/Off): On', 'Schalter (Ein/Aus): Ein'],
    ]);
    // One device looked up, not the whole list, and no part read.
    expect(h.fake.sent('inventory.list')).toHaveLength(0);
    expect(h.fake.sent('nodes.state.get')).toHaveLength(0);
  });

  it('is invalid without a device, part or command, or when the part is gone', async () => {
    expect((await service.validateConfig({})).map((error) => error.field)).toEqual([
      'nodeId',
      'endpointIds',
      'command',
    ]);
    expect(await service.validateConfig({ nodeId: '5', endpointIds: [1], command: 'onOff.on' })).toEqual([]);
    expect(await service.validateConfig({ nodeId: '5', endpointIds: [9], command: 'onOff.on' })).toEqual([
      { field: 'endpointIds', message: 'Part 9 of the device no longer exists.' },
    ]);
    expect(await service.validateConfig({ nodeId: '5', endpointIds: [3], command: 'onOff.on' })).toEqual([
      { field: 'command', message: 'Part 3 does not offer this command.' },
    ]);
    expect(await service.validateConfig({ nodeId: '7', endpointIds: [1], command: 'onOff.on' })).toEqual([
      { field: 'nodeId', message: 'The Matter device is no longer in the fabric.' },
    ]);
  });

  it('confirms only when every part confirmed, and runs as the system', async () => {
    const result = await run({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' });
    expect(result.outputHandle).toBe('confirmed');
    expect(result.payload).toMatchObject({
      before: true,
      matter: { outcome: 'confirmed', command: 'onOff.on', endpoints: [{ endpointId: 1 }, { endpointId: 2 }] },
    });
    const requested = h.entries().filter((entry) => entry.details.outcome === 'requested');
    expect(requested).toHaveLength(2);
    // The host's run ID is no UUID: every part of the run shares one derived from it.
    const correlationId = flowCorrelationId(RUN);
    expect(correlationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    for (const entry of requested) {
      expect(entry).toMatchObject({
        principal: { kind: 'system' },
        details: { commandOrigin: 'flow', correlationId, flowRunId: RUN, flowNodeId: 'node-1' },
      });
      expect(entry.details).not.toHaveProperty('requestedBy');
    }
    // The results name the run and node too.
    const results = h.entries().filter((entry) => entry.details.outcome === 'confirmed');
    expect(results).toHaveLength(2);
    for (const entry of results) expect(entry.details).toMatchObject({ flowRunId: RUN, flowNodeId: 'node-1' });
  });

  it('continues on the worst outcome: rejected beats confirmed; every part refused is refused', async () => {
    failing.add(2);
    expect((await run({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' }, 'run-a')).outputHandle).toBe(
      'rejected',
    );
    h.fake.health.set('5', health('5', { state: 'unreachable' }));
    const refused = await run({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' }, 'run-b');
    expect(refused.outputHandle).toBe('refused');
    expect((refused.payload as { matter: { endpoints: { reason: string }[] } }).matter.endpoints[0].reason).toBe(
      'device_unreachable',
    );
  });

  it('is refused when one part is refused and the other rejected', async () => {
    failing.add(1);
    const right = plugPart(2, 'Right');
    right.bridged = {
      uniqueId: null,
      nodeLabel: null,
      vendorName: null,
      productName: null,
      serialNumber: null,
      reachable: false,
    };
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), plugPart(1, 'Left'), right] })];
    const result = await run({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' });
    expect(result.outputHandle).toBe('refused');
    expect((result.payload as { matter: { endpoints: unknown[] } }).matter.endpoints).toEqual([
      expect.objectContaining({ endpointId: 1, outcome: 'rejected', result: 'rejected' }),
      expect.objectContaining({ endpointId: 2, outcome: 'refused', reason: 'device_unreachable' }),
    ]);
  });

  it('is uncertain when one part confirmed and the other timed out, and never sends it again', async () => {
    silent.add(2);
    const result = await run({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' });
    expect(result.outputHandle).toBe('uncertain');
    expect((result.payload as { matter: { endpoints: unknown[] } }).matter.endpoints).toEqual([
      expect.objectContaining({ endpointId: 1, outcome: 'confirmed' }),
      expect.objectContaining({ endpointId: 2, outcome: 'uncertain', result: 'uncertain' }),
    ]);
    expect(h.fake.sent('commands.invoke')).toHaveLength(2);
  });

  it('keeps the other parts when one fails unexpectedly: refused when never sent, uncertain once sent', async () => {
    const execute = h.commands.execute.bind(h.commands);
    jest.spyOn(h.commands, 'execute').mockImplementation((input) => {
      if (input.endpointId === 2) return Promise.reject(new Error('boom'));
      return execute(input);
    });
    const result = await run({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' }, 'run-a');
    // The command of part 2 was never remembered, so never sent.
    expect(result.outputHandle).toBe('refused');
    expect((result.payload as { matter: { endpoints: unknown[] } }).matter.endpoints).toEqual([
      expect.objectContaining({ endpointId: 1, outcome: 'confirmed' }),
      expect.objectContaining({ endpointId: 2, outcome: 'refused', result: null, reason: 'unexpected_error' }),
    ]);

    // Sent, then the wait for its result fails: it may have acted, so it is uncertain.
    jest.mocked(h.commands.execute).mockRestore();
    jest.spyOn(h.commands, 'settled').mockRejectedValue(new Error('boom'));
    const sent = await run({ nodeId: '5', endpointIds: [2], command: 'onOff.on' }, 'run-b');
    expect(sent.outputHandle).toBe('uncertain');
    expect(h.fake.sent('commands.invoke')).toHaveLength(2);
  });

  it('is refused, with nothing sent, when the device state cannot be read during a run', async () => {
    h.fake.handlers['nodes.state.get'] = () => {
      throw new SidecarTimeoutError('late');
    };
    const result = await run({ nodeId: '5', endpointIds: [1, 2], command: 'onOff.on' });
    expect(result.outputHandle).toBe('refused');
    expect((result.payload as { matter: { endpoints: unknown[] } }).matter.endpoints).toEqual([
      expect.objectContaining({ endpointId: 1, outcome: 'refused', reason: 'sidecar_unavailable' }),
      expect.objectContaining({ endpointId: 2, outcome: 'refused', reason: 'sidecar_unavailable' }),
    ]);
    expect(h.fake.sent('commands.invoke')).toHaveLength(0);
  });

  it('is refused when the sidecar does not match the plugin version', async () => {
    const status = h.fake.status.bind(h.fake);
    h.fake.status = () => ({ ...status(), state: 'degraded', reason: 'incompatible' }) as unknown as ConnectionStatus;
    const result = await run({ nodeId: '5', endpointIds: [1], command: 'onOff.on' });
    expect(result.outputHandle).toBe('refused');
    expect((result.payload as { matter: { endpoints: { reason: string }[] } }).matter.endpoints[0].reason).toBe(
      'sidecar_incompatible',
    );
    expect(h.fake.sent('commands.invoke')).toHaveLength(0);
  });

  it('still offers the commands of a jammed lock, which are refused when the flow runs', async () => {
    h.fake.health.set('5', health('5', { state: 'faulted' }));
    expect(await service.validateConfig({ nodeId: '5', endpointIds: [3], command: 'doorLock.lock' })).toEqual([]);
    const schema = (await service.schema({ nodeId: '5', endpointIds: [3] }, 'editor')) as Schema;
    expect(constsOf(schema.properties.command.oneOf)).toEqual(['doorLock.lock', 'doorLock.unlock']);
    const result = await run({ nodeId: '5', endpointIds: [3], command: 'doorLock.lock' });
    expect(result.outputHandle).toBe('refused');
    expect((result.payload as { matter: { endpoints: { reason: string }[] } }).matter.endpoints[0].reason).toBe(
      'device_faulted',
    );
  });

  it('keeps a saved choice valid and lists no parts while the device state cannot be read', async () => {
    h.fake.handlers['nodes.state.get'] = () => {
      throw new SidecarTimeoutError('late');
    };
    expect(await service.validateConfig({ nodeId: '5', endpointIds: [1], command: 'onOff.on' })).toEqual([]);
    const schema = (await service.schema({ nodeId: '5', endpointIds: [1] }, 'editor')) as Schema;
    expect(schema.properties.endpointIds).toBeUndefined();
    expect(schema.properties.command).toBeUndefined();
  });

  it('reads the device state once for all its parts', async () => {
    await service.schema({ nodeId: '5', endpointIds: [1, 2] }, 'editor');
    expect(h.fake.sent('nodes.state.get')).toHaveLength(1);
  });

  it('never sends a command twice for the same run and node', async () => {
    await run({ nodeId: '5', endpointIds: [1], command: 'onOff.on' });
    const again = await run({ nodeId: '5', endpointIds: [1], command: 'onOff.on' });
    expect(again.outputHandle).toBe('confirmed');
    expect(h.fake.sent('commands.invoke')).toHaveLength(1);
    expect(flowCommandId(RUN, 'node-1', 1)).toBe(flowCommandId(RUN, 'node-1', 1));
    expect(flowCommandId(RUN, 'node-1', 1)).not.toBe(flowCommandId(RUN, 'node-1', 2));
    expect(flowCommandId(RUN, 'node-1', 1)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('leaves a flow reference of another shape out of the audit entry rather than losing the entry', async () => {
    const data = { nodeId: '5', endpointIds: [1], command: 'onOff.on' };
    await service.execute({ id: 'node with spaces', data }, {}, { flowRunId: RUN });
    const requested = h.entries().find((entry) => entry.details.outcome === 'requested');
    expect(requested?.details).toMatchObject({ commandOrigin: 'flow', flowRunId: RUN });
    expect(requested?.details).not.toHaveProperty('flowNodeId');
  });

  it('is a resource and global node with one output per outcome and the host failure policy', () => {
    const definition = createMatterControlNode(() => service);
    expect(definition).toMatchObject({
      type: MATTER_CONTROL_NODE_TYPE,
      flowScopes: ['resource', 'global'],
      outputs: ['confirmed', 'rejected', 'uncertain', 'refused', 'failure'],
    });
    expect(service.failureBehavior({ failureBehavior: 'failure-output' })).toBe('failure-output');
    expect(service.failureBehavior({})).toBe('fail-flow');
  });
});

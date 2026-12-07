// A valve through the command service (ATT-1548 QA): a target level between the device's LevelStep steps is moved to
// the nearest step (or the maximum) before it is sent, since the device refuses it otherwise; a level on a step goes
// out unchanged. Without a level it opens fully, and a valve without the level feature gets no level at all. A valve
// still transitioning when the window ends has not answered no.
import { MatterFlowControlService } from '../flow/control.service';
import { ADMIN, createMatterHarness, endpoint, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import type { ExecuteCommand } from './command.service';

const VALVE = 0x0081;
const CURRENT_STATE = 0x0004;
const CURRENT_LEVEL = 0x0006;
const LEVEL_STEP = 0x000a;
const LEVEL_FEATURE = 1 << 1;

type Invoke = { body: { requestId: string; commandId: number; payload: Record<string, unknown> } };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const valve = (featureMap: number) =>
  node('5', {
    endpoints: [
      endpoint(0, [0x0028]),
      endpoint(1, [VALVE], {
        deviceTypes: [{ deviceTypeId: 0x0042, revision: 1 }],
        clusters: [
          {
            clusterId: VALVE,
            role: 'server',
            revision: 1,
            featureMap,
            attributeIds: [CURRENT_STATE, CURRENT_LEVEL, LEVEL_STEP],
            acceptedCommandIds: [0x00, 0x01],
          },
        ],
      }),
    ],
  });

describe('Matter valve commands', () => {
  let h: MatterHarness;
  const hold = (levelStep: number) =>
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: VALVE, attributeId: CURRENT_STATE, value: 0 },
      { endpointId: 1, clusterId: VALVE, attributeId: CURRENT_LEVEL, value: 0 },
      { endpointId: 1, clusterId: VALVE, attributeId: LEVEL_STEP, value: levelStep },
    ]);

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [valve(LEVEL_FEATURE)];
    hold(10);
    h.fake.handlers['commands.invoke'] = (options) => ({
      requestId: (options as unknown as Invoke).body.requestId,
      outcome: 'accepted',
      acceptedAt: new Date().toISOString(),
      reportedAt: null,
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 10_000, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  const open = (n: number, targetLevel?: number): ExecuteCommand => ({
    commandId: uuid(n),
    nodeId: '5',
    endpointId: 1,
    profileKey: 'valve',
    profileCommandId: 'open',
    args: targetLevel === undefined ? {} : { targetLevel },
    confirmed: true,
    origin: 'direct',
    actor: ADMIN,
  });
  const payloads = () => (h.fake.sent('commands.invoke') as unknown as Invoke[]).map(({ body }) => body.payload);
  const sentLevels = () => payloads().map((payload) => payload['targetLevel']);

  it.each([
    [55, 60],
    [50, 50],
    [3, 10],
    [100, 100],
  ])('sends a target level of %i as %i', async (requested, sent) => {
    await h.commands.execute(open(1, requested));
    expect(sentLevels()).toEqual([sent]);
  });

  it.each([
    [97, 100],
    [74, 60],
    [75, 90],
  ])('with LevelStep 30 sends %i as %i: the nearest step or the maximum', async (requested, sent) => {
    hold(30);
    await h.commands.execute(open(1, requested));
    expect(sentLevels()).toEqual([sent]);
  });

  it('opens fully without a level when the valve has the level feature', async () => {
    await h.commands.execute(open(1));
    expect(sentLevels()).toEqual([100]);
  });

  it('sends no level to a valve without the level feature', async () => {
    h.fake.nodes = [valve(0)];
    await h.commands.execute(open(1));
    expect(payloads()).toEqual([{}]);
  });

  it('leaves a valve still transitioning at the end of the window unconfirmed, not contradicted', async () => {
    h.commands.timings.confirmationWindowMs = 10;
    h.fake.handlers['attributes.read'] = () => ({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      observedAt: new Date().toISOString(),
      values: [{ clusterId: VALVE, attributeId: CURRENT_STATE, value: 2 }],
    });
    const flow = new MatterFlowControlService(h.reads, h.state, h.commands);
    const result = await flow.execute(
      { id: 'node-1', data: { nodeId: '5', endpointIds: [1], command: 'valve.close' } },
      {},
      { flowRunId: 'run-1' },
    );
    expect(result.outputHandle).toBe('uncertain');
    expect((result.payload as { matter: { endpoints: unknown[] } }).matter.endpoints).toEqual([
      expect.objectContaining({ result: 'unconfirmed' }),
    ]);
  });

  it('answers a replayed flow run whose level was moved to a step with the same outcome, sending nothing again', async () => {
    h.commands.timings.confirmationWindowMs = 10;
    h.fake.handlers['attributes.read'] = () => ({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      observedAt: new Date().toISOString(),
      values: [{ clusterId: VALVE, attributeId: CURRENT_STATE, value: 1 }],
    });
    const flow = new MatterFlowControlService(h.reads, h.state, h.commands);
    const data = { nodeId: '5', endpointIds: [1], command: 'valve.open', arg_targetLevel: 55 };
    const first = await flow.execute({ id: 'node-1', data }, {}, { flowRunId: 'aB3-x_Y-9zQ' });
    const again = await flow.execute({ id: 'node-1', data }, {}, { flowRunId: 'aB3-x_Y-9zQ' });
    expect(first.outputHandle).toBe('confirmed');
    expect(again).toEqual(first);
    expect(sentLevels()).toEqual([60]);
  });
});

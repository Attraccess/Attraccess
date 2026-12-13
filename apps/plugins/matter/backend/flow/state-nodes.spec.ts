// The five node definitions: their fixed contract, which output each result leaves by, and that the incoming payload
// is passed on with one `matter` object.
import { createMatterStateNodes, type StateNodeServices } from './state-nodes';
import { unavailable } from './reading';

type Executing = {
  execute(node: unknown, input: unknown, context: unknown): Promise<{ payload: object; outputHandle: string }>;
  getFailureBehavior(config: object): string;
};

describe('Matter state and event node definitions', () => {
  const output = {
    ...unavailable(null, 'timeout'),
    capability: 'onOff.onOff',
    nodeId: '1',
    endpointId: 1,
    deviceName: 'Plug',
  };
  const services = {
    schemas: { schema: jest.fn(async () => ({ type: 'object' })), validate: jest.fn(async () => []) },
    triggers: { nodesChanging: jest.fn() },
    reads: { read: jest.fn() },
    waits: { wait: jest.fn() },
  };
  const logger = { warn: jest.fn() };
  const nodes = createMatterStateNodes(() => services as unknown as StateNodeServices, logger);
  const nodeOf = (type: string) => nodes.find((node) => node.type === type) as (typeof nodes)[number];

  it('keeps type IDs, labels, outputs and scopes', () => {
    expect(nodes.map(({ type, label, outputs, isInput }) => [type, label, outputs, isInput === true])).toEqual([
      ['plugin.matter.event', 'Matter event', ['output'], true],
      ['plugin.matter.state-changed', 'Matter state changed', ['output'], true],
      ['plugin.matter.health-changed', 'Matter device health changed', ['output'], true],
      ['plugin.matter.read-state', 'Matter read state', ['output', 'unavailable', 'failure'], false],
      ['plugin.matter.wait-for-state', 'Matter wait for state', ['output', 'timeout', 'detached', 'failure'], false],
    ]);
    for (const node of nodes) expect(node.flowScopes).toEqual(['resource', 'global']);
  });

  it.each([
    [true, 'output'],
    [false, 'unavailable'],
  ])('leaves a read that is available=%s by %s, replacing an earlier matter object', async (available, handle) => {
    const matter = { ...output, available };
    services.reads.read.mockResolvedValue(matter);
    const read = nodeOf('plugin.matter.read-state') as unknown as Executing;
    expect(await read.execute({ data: {} }, { resource: 3, matter: { old: true } }, {})).toEqual({
      payload: { resource: 3, matter },
      outputHandle: handle,
    });
  });

  it.each([
    ['matched', 'output'],
    ['timeout', 'timeout'],
    ['detached', 'detached'],
  ])('leaves a wait that ended as %s by %s', async (outcome, handle) => {
    services.waits.wait.mockResolvedValue({ ...output, outcome });
    const wait = nodeOf('plugin.matter.wait-for-state') as unknown as Executing;
    expect((await wait.execute({ data: {} }, {}, {})).outputHandle).toBe(handle);
    expect(wait.getFailureBehavior({})).toBe('fail-flow');
    expect(wait.getFailureBehavior({ failureBehavior: 'failure-output' })).toBe('failure-output');
  });

  it.each([
    ['plugin.matter.read-state', services.reads.read],
    ['plugin.matter.wait-for-state', services.waits.wait],
  ])('passes on no earlier value when %s fails with Log and continue', async (type, run) => {
    run.mockRejectedValue(new Error('The Matter device is no longer in the fabric.'));
    const node = nodeOf(type) as unknown as Executing;
    const data = {
      nodeId: '12',
      endpointId: 1,
      value: 'electricalEnergy.importedCumulative',
      failureBehavior: 'log-and-continue',
    };
    const input = { resource: 3, matter: { value: 150, unit: 'W' } };
    expect(await node.execute({ data }, input, {})).toEqual({
      payload: {
        resource: 3,
        matter: expect.objectContaining({ available: false, value: null, unit: 'kWh', nodeId: '12', lastKnown: null }),
        flowError: { kind: 'node-failure', message: 'The Matter device is no longer in the fabric.' },
      },
      outputHandle: 'output',
    });
    expect(logger.warn).toHaveBeenLastCalledWith(expect.stringContaining('no longer in the fabric'));
    for (const failureBehavior of ['fail-flow', 'failure-output']) {
      await expect(node.execute({ data: { ...data, failureBehavior } }, input, {})).rejects.toThrow('no longer');
    }
  });

  it('takes a saved trigger node into account soon after it was checked', async () => {
    await nodeOf('plugin.matter.event').validateConfig?.({} as never, {} as never);
    expect(services.triggers.nodesChanging).toHaveBeenCalledTimes(1);
    await nodeOf('plugin.matter.read-state').validateConfig?.({} as never, {} as never);
    expect(services.triggers.nodesChanging).toHaveBeenCalledTimes(1);
  });
});

import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { controlNode, hostDataWithFlows, readNode } from '../persistence.test-utils';
import { configurationFlowImpacts } from './flow-references';
import type { WagoConfigurationSnapshot } from './model';

describe('flows a configuration change would break', () => {
  const previous: WagoConfigurationSnapshot = {
    version: 1,
    physicalPoints: [
      { id: 'in', hardwareProfile: '751-9301', channel: 4 },
      { id: 'out', hardwareProfile: '751-9301', channel: 0 },
    ],
    logicalChannels: [
      {
        id: 'contact',
        physicalPointId: 'in',
        profile: 'generic-monitored-input',
        capabilities: ['input'],
        disconnectPolicy: { mode: 'hold' },
      },
      {
        id: 'lock',
        physicalPointId: 'out',
        profile: 'generic-digital-output',
        capabilities: ['output'],
        disconnectPolicy: { mode: 'immediate' },
      },
    ],
  };
  const owner = { resourceId: 4, flowId: 6, flowName: 'Open workshop' };
  const flow = { resourceId: 4, flowId: 6, flowName: 'Open workshop' };
  const findNodes = jest.fn();
  const context = { hostData: hostDataWithFlows(findNodes) } as unknown as PluginContext;
  beforeEach(() =>
    findNodes
      .mockReset()
      .mockResolvedValue([
        controlNode('open', { parts: ['lock'], action: 'set' }, owner),
        controlNode('close', { parts: ['lock'], action: 'set' }, owner),
        readNode('door', { part: 'contact' }, { flowId: 9, flowName: 'Lock up' }),
      ]),
  );

  const withLock = (change: Partial<WagoConfigurationSnapshot['logicalChannels'][number]>) => ({
    ...previous,
    logicalChannels: previous.logicalChannels.map((channel) =>
      channel.id === 'lock' ? { ...channel, ...change } : channel,
    ),
  });

  it('reports a removed part with each flow that used it once', async () => {
    const current = { ...previous, logicalChannels: [] };
    await expect(configurationFlowImpacts(context, 1, previous, current)).resolves.toEqual([
      { channelId: 'contact', change: 'removed', flows: [{ resourceId: null, flowId: 9, flowName: 'Lock up' }] },
      { channelId: 'lock', change: 'removed', flows: [flow] },
    ]);
    expect(findNodes).toHaveBeenCalledWith({
      type: 'output.device.control',
      dataEquals: { provider: 'wago', deviceId: '1' },
    });
  });

  it.each([
    { change: 'disabled', current: withLock({ enabled: false }) },
    { change: 'changed', current: withLock({ capabilities: ['output', 'pulse'], pulse: { durationMs: 100 } }) },
  ])('reports a $change part', async ({ change, current }) => {
    await expect(configurationFlowImpacts(context, 1, previous, current)).resolves.toEqual([
      { channelId: 'lock', change, flows: [flow] },
    ]);
  });

  it.each([
    ['nothing changed', previous],
    ['commands still work', withLock({ disconnectPolicy: { mode: 'hold' } })],
    [
      'only the terminal moved',
      {
        ...previous,
        physicalPoints: previous.physicalPoints.map((point) => ({ ...point, channel: point.channel + 1 })),
      },
    ],
  ])('reports nothing when %s', async (_case, current) => {
    await expect(configurationFlowImpacts(context, 1, previous, current)).resolves.toEqual([]);
  });

  it('reports nothing for a removed part no flow uses, or when nothing was published before', async () => {
    findNodes.mockResolvedValue([]);
    await expect(configurationFlowImpacts(context, 1, previous, { ...previous, logicalChannels: [] })).resolves.toEqual(
      [],
    );
    await expect(configurationFlowImpacts(context, 1, null, previous)).resolves.toEqual([]);
  });
});

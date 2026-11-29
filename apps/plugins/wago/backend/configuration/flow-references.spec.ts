import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { flowNode, hostDataWithFlows } from '../persistence.test-utils';
import { configurationFlowImpacts } from './flow-references';
import type { WagoConfigurationSnapshot } from './model';

describe('configuration flow impacts', () => {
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
        profile: 'guarded-enable-request',
        capabilities: ['output', 'guard'],
        disconnectPolicy: { mode: 'immediate' },
        guard: { channelId: 'contact', when: 'on' },
      },
    ],
  };
  const findNodes = jest.fn().mockResolvedValue([
    flowNode({
      id: 'guarded-command',
      resourceId: 4,
      type: 'plugin.wago.command',
      data: { controllerId: 1, channelId: 'lock' },
    }),
    flowNode({
      id: 'unrelated',
      resourceId: 5,
      type: 'plugin.wago.input',
      data: { controllerId: 1, channelId: 'other' },
    }),
  ]);
  const context = { hostData: hostDataWithFlows(findNodes) } as unknown as PluginContext;

  it('includes actual flow references affected indirectly through a reassigned guard', async () => {
    const current = {
      ...previous,
      physicalPoints: previous.physicalPoints.map((point) => (point.id === 'in' ? { ...point, channel: 5 } : point)),
    };
    const impacts = await configurationFlowImpacts(context, 1, previous, current);
    expect(impacts).toEqual([
      expect.objectContaining({ channelId: 'contact', references: [] }),
      expect.objectContaining({
        channelId: 'lock',
        references: [
          { resourceId: 4, flowId: null, flowName: null, nodeId: 'guarded-command', nodeType: 'plugin.wago.command' },
        ],
      }),
    ]);
    expect(findNodes).toHaveBeenCalledWith({ typePrefix: 'plugin.wago.', dataEquals: { controllerId: 1 } });
  });

  it('reports nothing for an unchanged snapshot, whatever flows use it', async () => {
    await expect(configurationFlowImpacts(context, 1, previous, previous)).resolves.toEqual([]);
  });

  /** The same configuration with another disconnect value on the commanded output. */
  const reconfigured = {
    ...previous,
    logicalChannels: previous.logicalChannels.map((channel) =>
      channel.id === 'lock' ? { ...channel, disconnectPolicy: { mode: 'hold' as const } } : channel,
    ),
  };

  it.each([
    { change: 'keeps the command valid', current: reconfigured, fails: false },
    {
      change: 'removes the commanded output',
      current: { ...previous, logicalChannels: previous.logicalChannels.slice(0, 1) },
      fails: true,
    },
    {
      change: 'makes the output pulsed',
      current: {
        ...previous,
        logicalChannels: previous.logicalChannels.map((channel) =>
          channel.id === 'lock'
            ? { ...channel, capabilities: ['output' as const, 'pulse' as const], pulse: { durationMs: 100 } }
            : channel,
        ),
      },
      fails: true,
    },
  ])('says command nodes will fail only when a change that $change', async ({ current, fails }) => {
    findNodes.mockResolvedValueOnce([
      flowNode({
        id: 'switch-command',
        resourceId: 4,
        type: 'plugin.wago.command',
        data: { controllerId: 1, channelId: 'lock', action: 'set' },
      }),
    ]);
    const [impact] = await configurationFlowImpacts(context, 1, previous, current);
    expect(impact.message.includes('command nodes will fail')).toBe(fails);
  });

  it('has a German text for every impact message, with and without failing command nodes', async () => {
    const german = JSON.parse(
      readFileSync(join(__dirname, '../../frontend/src/server-messages.de.json'), 'utf8'),
    ) as Record<string, string>;
    const guardMoved = {
      ...previous,
      physicalPoints: previous.physicalPoints.map((point) => (point.id === 'in' ? { ...point, channel: 5 } : point)),
    };
    const changes = [
      guardMoved,
      reconfigured,
      { ...previous, logicalChannels: previous.logicalChannels.slice(0, 1) },
      {
        ...previous,
        logicalChannels: previous.logicalChannels.map((channel) =>
          channel.id === 'lock' ? { ...channel, enabled: false as const } : channel,
        ),
      },
    ];
    const messages = new Set<string>();
    for (const current of changes)
      for (const action of ['set', 'pulse']) {
        findNodes.mockResolvedValueOnce([
          flowNode({
            id: 'command',
            resourceId: 4,
            type: 'plugin.wago.command',
            data: { controllerId: 1, channelId: 'lock', action },
          }),
        ]);
        for (const impact of await configurationFlowImpacts(context, 1, previous, current))
          messages.add(impact.message);
      }
    // Each base message appears both alone and with the failing-commands suffix.
    expect([...messages].filter((message) => message.includes('command nodes will fail'))).toHaveLength(4);
    expect([...messages].filter((message) => !german[message])).toEqual([]);
  });

  it('reports global-flow nodes with their flow and no resource', async () => {
    findNodes.mockResolvedValueOnce([
      flowNode({
        id: 'global-command',
        resourceId: null,
        flowId: 9,
        flowName: 'Power off all',
        type: 'plugin.wago.command',
        data: { controllerId: 1, channelId: 'lock' },
      }),
    ]);
    const impacts = await configurationFlowImpacts(context, 1, previous, reconfigured);
    expect(impacts[0].references).toEqual([
      {
        resourceId: null,
        flowId: 9,
        flowName: 'Power off all',
        nodeId: 'global-command',
        nodeType: 'plugin.wago.command',
      },
    ]);
  });
});

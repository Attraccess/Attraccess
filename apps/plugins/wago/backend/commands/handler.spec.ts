import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { flowNode, hostDataWithFlows } from '../persistence.test-utils';
import { controllerRow } from '../rows.test-utils';
import { spyOnWagoStorage } from '../storage-spy.test-utils';
import { createWagoTestStorage } from '../storage/testing';
import { WagoCommandHandler } from './handler';
import type { WagoConfigurationRevision } from '../configuration/revision.entity';

describe('WAGO command form', () => {
  const revision = {
    revision: 3,
    snapshot: JSON.stringify({
      logicalChannels: [
        { id: 'door-contact', profile: 'generic-monitored-input', capabilities: ['input'] },
        { id: 'door-lock', profile: 'pulsed-lock-bank', capabilities: ['output', 'pulse'], pulse: { durationMs: 500 } },
        { id: 'lamp', profile: 'generic-digital-output', capabilities: ['output'] },
      ],
    }),
  } as WagoConfigurationRevision;
  const appliedRevision = jest.fn();
  const findNodes = jest
    .fn()
    .mockResolvedValue([flowNode({ id: 'other-node', resourceId: 7, flowId: 3, flowName: 'Main flow' })]);
  const storage = createWagoTestStorage();
  const spy = spyOnWagoStorage(storage);
  const draftLookup = spy.spied.configurationDrafts.findOne;
  const handler = new WagoCommandHandler({
    context: { hostData: hostDataWithFlows(findNodes), ...spy.context } as unknown as PluginContext,
    controllers: () => storage.tables.controllers,
    claimedController: jest.fn(),
    getSettings: jest.fn(),
    appliedRevision,
  });

  beforeAll(async () => {
    await storage.tables.controllers.insert(
      controllerRow({ id: 1, name: 'Workshop', hardwareId: 'workshop', trustState: 'claimed' }),
    );
    await storage.tables.configurationDrafts.insert({
      controllerId: 1,
      snapshot: '{}',
      presetProvenance: JSON.stringify({ editor: { names: { 'door-lock': 'Workshop door lock' } } }),
      updatedAt: '2026-09-05T12:00:00.000Z',
    });
  });

  beforeEach(() => appliedRevision.mockResolvedValue(revision));

  it.each([true, false])('previews the selected device, channel and set %s operation', async (value) => {
    const schema = await handler.schema({ controllerId: 1, channelId: 'lamp', action: 'set', value }, 2);
    expect(schema.preview).toMatchObject([
      { label: 'Device', value: 'Workshop' },
      { label: 'Channel', value: 'lamp' },
      { label: 'Action', value: value ? 'Turn ON' : 'Turn OFF' },
    ]);
  });

  it('previews a pulse using the applied channel name and duration', async () => {
    const schema = await handler.schema({ controllerId: 1, channelId: 'door-lock', action: 'pulse' }, 2);
    expect(schema.preview).toMatchObject([
      { label: 'Device', value: 'Workshop' },
      { label: 'Channel', value: 'Workshop door lock' },
      { label: 'Action', value: 'Pulse · 500 ms' },
    ]);
  });

  it('resolves canvas summaries without draft or cross-resource reference queries', async () => {
    draftLookup.mockClear();
    findNodes.mockClear();
    appliedRevision.mockResolvedValueOnce({
      ...revision,
      presetProvenance: JSON.stringify({ editor: { names: { 'door-lock': 'Applied door' } } }),
    });
    const schema = await handler.schema({ controllerId: 1, channelId: 'door-lock', action: 'pulse' }, 2, true);
    expect(schema.properties).toEqual({});
    expect(schema.preview).toMatchObject([
      { label: 'Device', value: 'Workshop' },
      { label: 'Channel', value: 'Applied door' },
      { label: 'Action', value: 'Pulse · 500 ms' },
    ]);
    expect(draftLookup).not.toHaveBeenCalled();
    expect(findNodes).not.toHaveBeenCalled();
  });

  it('lists only output channels and shows cross-resource conflict help', async () => {
    const schema = await handler.schema({ controllerId: 1, channelId: 'door-lock', action: 'set' }, 2);
    expect(schema).toMatchObject({
      properties: {
        channelId: {
          oneOf: [{ const: 'door-lock', title: 'Workshop door lock' }, { const: 'lamp' }],
          description: expect.stringContaining('resource 7 / flow "Main flow" / node other-node'),
        },
        action: { oneOf: [{ const: 'pulse', title: 'Trigger pulse' }], description: expect.stringContaining('500 ms') },
      },
    });
    expect(schema.properties).not.toHaveProperty('expectedConfigurationRevision');
    expect(schema.required).not.toContain('expectedConfigurationRevision');
    expect(schema.properties).not.toHaveProperty('value');
    expect((schema.properties as Record<string, unknown>).action).not.toHaveProperty('default');
  });

  it('does not expose operations for an input-only channel', async () => {
    const schema = await handler.schema({ controllerId: 1, channelId: 'door-contact' }, 2);
    expect(schema.properties).not.toHaveProperty('action');
    expect(schema.required).toEqual(expect.arrayContaining(['channelId', 'action']));
  });

  it('does not offer pulses for non-pulsed outputs', async () => {
    const schema = await handler.schema({ controllerId: 1, channelId: 'lamp' }, 2);
    expect(schema.properties).toMatchObject({
      action: { oneOf: [{ const: 'set', title: 'Turn on / turn off' }], default: 'set' },
      value: { type: 'boolean', default: false },
    });
  });

  it('defaults new pulsed nodes to the configured behavior', async () => {
    const schema = await handler.schema({ controllerId: 1, channelId: 'door-lock' }, 2);
    expect(schema.properties).toMatchObject({ action: { default: 'pulse' } });
  });

  it.each([true, false])('rejects a legacy set %s on a pulsed channel with correction instructions', async (value) => {
    const config = { controllerId: 1, channelId: 'door-lock', action: 'set', value, expectedConfigurationRevision: 3 };
    expect(await handler.validate(config)).toEqual([
      { field: 'action', message: expect.stringContaining('explicitly select Trigger pulse') },
    ]);
    await expect(handler.execute(config)).rejects.toThrow('explicitly select Trigger pulse');
  });

  it('rejects pulses on switched outputs and accepts the configured operations', async () => {
    const config = { controllerId: 1, expectedConfigurationRevision: 3 };
    expect(await handler.validate({ ...config, channelId: 'lamp', action: 'pulse' })).toEqual([
      { field: 'action', message: expect.stringContaining('switched') },
    ]);
    expect(await handler.validate({ ...config, channelId: 'lamp', action: 'set', value: true })).toEqual([]);
    expect(await handler.validate({ ...config, channelId: 'door-lock', action: 'pulse' })).toEqual([]);
  });

  it('allows release only for manual commands on an applied output', async () => {
    const config = { controllerId: 1, expectedConfigurationRevision: 3, action: 'release', channelId: 'door-lock' };
    expect(await handler.validate(config)).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'action' })]),
    );
    expect(await handler.validate(config, new Map(), true)).toEqual([]);
    expect(await handler.validate({ ...config, channelId: 'door-contact' }, new Map(), true)).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'channelId' })]),
    );
    expect(await handler.validate({ ...config, expectedConfigurationRevision: 2 }, new Map(), true)).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'expectedConfigurationRevision' })]),
    );
  });

  it('keeps an unapplied controller incomplete with actionable help', async () => {
    appliedRevision.mockResolvedValue(null);
    const schema = await handler.schema({ controllerId: 1 }, 2);
    expect(schema.properties).toMatchObject({
      controllerId: { description: expect.stringContaining('wait for the controller') },
    });
    expect(schema.required).toEqual(expect.arrayContaining(['channelId', 'action']));
  });

  describe('channel ownership', () => {
    const config = { controllerId: 1, channelId: 'lamp', action: 'set', value: true };
    const description = async (...args: [number | null, boolean, number | null]) => {
      const schema = await handler.schema(config, ...args);
      return (schema.properties as { channelId: { description?: string } }).channelId.description;
    };

    beforeEach(() => {
      findNodes.mockClear();
      findNodes.mockResolvedValue([flowNode({ id: 'other-node', resourceId: 7, flowId: 3, flowName: 'Main flow' })]);
    });

    it('does not skip rows with a NULL resourceId when checking resource flows', async () => {
      findNodes.mockResolvedValue([flowNode({ id: 'global-node', flowId: 5 })]);
      expect(await description(2, false, null)).toContain('global flow 5 / node global-node');
      expect(findNodes).toHaveBeenCalledWith(expect.objectContaining({ excludeResourceId: 2 }));
    });

    it('names the global flow that also controls the channel', async () => {
      findNodes.mockResolvedValue([flowNode({ id: 'global-node', flowId: 5, flowName: 'Power off all' })]);
      expect(await description(2, false, null)).toContain('global flow "Power off all" / node global-node');
    });

    it('leaves out only the flow being edited, so another flow of the same resource is reported', async () => {
      findNodes.mockResolvedValue([flowNode({ id: 'second-node', resourceId: 2, flowId: 9, flowName: 'Night' })]);

      expect(await description(2, false, 8)).toContain('resource 2 / flow "Night" / node second-node');

      expect(findNodes).toHaveBeenCalledWith(expect.objectContaining({ excludeFlowId: 8 }));
      expect(findNodes).not.toHaveBeenCalledWith(expect.objectContaining({ excludeResourceId: expect.anything() }));
    });

    it('treats a global flow as its own owner and excludes only its own nodes', async () => {
      expect(await description(null, false, 5)).toContain('resource 7 / flow "Main flow" / node other-node');
      expect(findNodes).toHaveBeenCalledWith(expect.objectContaining({ excludeFlowId: 5 }));
      expect(findNodes).not.toHaveBeenCalledWith(expect.objectContaining({ excludeResourceId: expect.anything() }));
    });
  });
});

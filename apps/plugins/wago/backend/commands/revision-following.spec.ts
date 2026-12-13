import { randomUUID } from 'node:crypto';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { controllerRow } from '../rows.test-utils';
import { createWagoTestStorage } from '../storage/testing';
import type { WagoConfigurationRevision } from '../configuration/revision.entity';
import { WagoCommandHandler } from './handler';

type Channel = {
  id: string;
  capabilities: string[];
  physicalPointId?: string;
  disconnectPolicy?: { mode: string; timeoutMs?: number };
  invert?: boolean;
  pulse?: { durationMs: number };
  enabled?: false;
};

describe('a saved command node across configuration revisions', () => {
  const lamp: Channel = {
    id: 'lamp',
    capabilities: ['output'],
    physicalPointId: 'do-1',
    disconnectPolicy: { mode: 'hold' },
  };
  const lock: Channel = { id: 'lock', capabilities: ['output', 'pulse'], pulse: { durationMs: 500 } };
  /** The controller accepts whatever it is sent. */
  const publish = jest.fn((_serverId: number, _topic: string, payload: string) =>
    handler.acknowledge(1, Buffer.from(JSON.stringify({ id: JSON.parse(payload).id, status: 'accepted' }))),
  );
  let applied: WagoConfigurationRevision;
  let handler: WagoCommandHandler;

  const apply = (revision: number, logicalChannels: Channel[], names: Record<string, string> = {}) => {
    applied = {
      revision,
      snapshot: JSON.stringify({ logicalChannels }),
      presetProvenance: JSON.stringify({ editor: { names } }),
    } as WagoConfigurationRevision;
  };
  /** A node as saved before nodes stopped naming a revision. */
  const savedNode = {
    controllerId: 1,
    channelId: 'lamp',
    action: 'set',
    value: true,
    expectedConfigurationRevision: 1,
  };
  const sentRevision = () => JSON.parse(publish.mock.calls.at(-1)?.[2] ?? '{}').expectedConfigurationRevision;

  beforeEach(async () => {
    publish.mockClear();
    const storage = createWagoTestStorage();
    await storage.tables.controllers.insert(
      controllerRow({ id: 1, hardwareId: 'cc100-01', trustState: 'claimed', mqttServerId: 2 }),
    );
    handler = new WagoCommandHandler({
      context: { mqtt: { publish } } as unknown as PluginContext,
      controllers: () => storage.tables.controllers,
      claimedController: async () => (await storage.tables.controllers.get(1))!,
      getSettings: async () => ({ operationalPrefix: 'attraccess/wago' }),
      appliedRevision: async () => applied,
    });
    apply(1, [lamp, lock]);
  });

  it('keeps working after its output is renamed, reconfigured and other channels change', async () => {
    await handler.execute(savedNode);
    expect(sentRevision()).toBe(1);

    apply(2, [lamp, lock], { lamp: 'Renamed lamp' });
    await expect(handler.validate(savedNode)).resolves.toEqual([]);
    await handler.execute(savedNode);
    expect(sentRevision()).toBe(2);

    // Moved to another physical output, inverted, with another disconnect policy, and the pulsed lock removed.
    apply(
      3,
      [{ ...lamp, physicalPointId: 'do-2', invert: true, disconnectPolicy: { mode: 'watchdog', timeoutMs: 5000 } }],
      { lamp: 'Renamed lamp' },
    );
    await expect(handler.validate(savedNode)).resolves.toEqual([]);
    await handler.execute(savedNode);
    expect(sentRevision()).toBe(3);
  });

  it('keeps pulsing after the pulse duration changes', async () => {
    const node = { controllerId: 1, channelId: 'lock', action: 'pulse' };
    apply(4, [lamp, { ...lock, pulse: { durationMs: 2000 } }]);
    await handler.execute(node);
    expect(sentRevision()).toBe(4);
  });

  it.each([
    { change: 'its output is removed', channels: [lock], message: 'no longer exists' },
    {
      change: 'its channel is no longer an output',
      channels: [{ id: 'lamp', capabilities: ['input'] }],
      message: 'no longer supports output commands',
    },
    {
      change: 'its output becomes pulsed',
      channels: [{ ...lock, id: 'lamp' }],
      message: 'configured as pulsed',
    },
    {
      change: 'its channel is disabled',
      channels: [{ ...lamp, enabled: false as const }],
      message: 'no longer supports output commands',
    },
  ])('fails clearly, without publishing, once $change', async ({ channels, message }) => {
    apply(2, channels);
    await expect(handler.validate(savedNode)).resolves.toEqual([
      expect.objectContaining({ message: expect.stringContaining(message) }),
    ]);
    await expect(handler.execute(savedNode)).rejects.toThrow(message);
    expect(publish).not.toHaveBeenCalled();
  });

  it.each([
    { change: 'its output becomes switched', channel: { id: 'lock', capabilities: ['output'] }, message: 'switched' },
    {
      change: 'its pulse settings become invalid',
      channel: { ...lock, pulse: { durationMs: 0 } },
      message: 'invalid pulse settings',
    },
  ])('refuses a pulse node at execution, without publishing, once $change', async ({ channel, message }) => {
    const node = { controllerId: 1, channelId: 'lock', action: 'pulse' };
    await handler.execute(node);
    publish.mockClear();
    apply(2, [lamp, channel]);
    await expect(handler.execute(node)).rejects.toThrow(message);
    expect(publish).not.toHaveBeenCalled();
  });

  it('still refuses a manual command made from an older revision', async () => {
    apply(2, [lamp]);
    await expect(handler.execute(savedNode, randomUUID(), 'manual')).rejects.toThrow('configuration changed');
    expect(publish).not.toHaveBeenCalled();
  });
});

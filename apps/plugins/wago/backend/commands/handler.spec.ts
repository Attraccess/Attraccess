import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { controllerRow } from '../rows.test-utils';
import { spyOnWagoStorage } from '../storage-spy.test-utils';
import { createWagoTestStorage } from '../storage/testing';
import { WagoCommandHandler } from './handler';
import type { WagoConfigurationRevision } from '../configuration/revision.entity';

describe('WAGO command checks', () => {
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
  const storage = createWagoTestStorage();
  const spy = spyOnWagoStorage(storage);
  const handler = new WagoCommandHandler({
    context: spy.context as unknown as PluginContext,
    controllers: () => storage.tables.controllers,
    claimedController: jest.fn(),
    getSettings: jest.fn(),
    appliedRevision,
  });

  beforeAll(async () => {
    await storage.tables.controllers.insert(
      controllerRow({ id: 1, name: 'Workshop', hardwareId: 'workshop', trustState: 'claimed' }),
    );
  });

  beforeEach(() => appliedRevision.mockResolvedValue(revision));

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
    expect(await handler.validate(config, true)).toEqual([]);
    expect(await handler.validate({ ...config, channelId: 'door-contact' }, true)).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'channelId' })]),
    );
    expect(await handler.validate({ ...config, expectedConfigurationRevision: 2 }, true)).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'expectedConfigurationRevision' })]),
    );
  });

  it('refuses a command while no configuration is applied', async () => {
    appliedRevision.mockResolvedValue(null);
    await expect(
      handler.execute({ controllerId: 1, channelId: 'lamp', action: 'set', value: true }),
    ).rejects.toMatchObject({ kind: 'refused', message: expect.stringContaining('no applied configuration') });
  });

  describe('a publish that fails', () => {
    const config = { controllerId: 1, channelId: 'lamp', action: 'set', value: true, acknowledgementTimeoutSeconds: 1 };
    const publish = jest.fn();
    const sender = new WagoCommandHandler({
      context: { ...spy.context, mqtt: { publish } } as unknown as PluginContext,
      controllers: () => storage.tables.controllers,
      claimedController: async () => ({ mqttServerId: 1, hardwareId: 'workshop' }) as never,
      getSettings: async () => ({ operationalPrefix: 'attraccess/wago' }) as never,
      appliedRevision,
    });

    it('waits for the controller when the broker did not answer in time: the command may be on its way', async () => {
      publish.mockRejectedValue(Object.assign(new Error('slow broker'), { name: 'MqttAcknowledgementTimeoutError' }));
      await expect(sender.execute(config)).rejects.toMatchObject({ kind: 'acknowledgement-timeout' });
    });

    it('fails at once when the command was not sent', async () => {
      publish.mockRejectedValue(new Error('not connected'));
      await expect(sender.execute(config)).rejects.toMatchObject({ kind: 'transport-dispatch' });
    });
  });

  it.each([
    { change: { controllerId: 'one' }, field: 'controllerId' },
    { change: { controllerId: 99 }, field: 'controllerId' },
    { change: { channelId: ' ' }, field: 'channelId' },
    { change: { action: 'toggle' }, field: 'action' },
    { change: { value: 'on' }, field: 'value' },
    { change: { acknowledgementTimeoutSeconds: 0 }, field: 'acknowledgementTimeoutSeconds' },
    { change: { acknowledgementTimeoutSeconds: 301 }, field: 'acknowledgementTimeoutSeconds' },
  ])('refuses $change', async ({ change, field }) => {
    const config = { controllerId: 1, channelId: 'lamp', action: 'set', value: true, ...change };
    expect(await handler.validate(config)).toEqual([expect.objectContaining({ field })]);
    await expect(handler.execute(config)).rejects.toMatchObject({ kind: 'refused' });
  });
});

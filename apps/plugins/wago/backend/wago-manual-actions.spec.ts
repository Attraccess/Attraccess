import { createHash } from 'node:crypto';
import { createMock } from '@golevelup/ts-jest';
import type { PluginContext, PluginMqttMessage } from '@attraccess/plugins-backend-sdk';
import { WagoService } from './controllers/service';
import { createWagoTestStorage } from './storage/testing';

const principal = { userId: 42, authenticationMethod: 'api-token' as const, apiTokenId: 17 };
const privateValue = 'private-fixture-password';
async function fixture() {
  const test = createWagoTestStorage();
  const { tables } = test;
  const now = '2026-01-01T00:00:00.000Z';
  await tables.controllers.insert({
    id: 7,
    hardwareId: 'fixture',
    trustState: 'claimed',
    mqttServerId: 2,
    enrollmentId: 3,
    pairingCodeHash: createHash('sha256').update('pair').digest('hex'),
    compatibilityError: null,
    protocolVersion: '1.0.0',
    runtimeVersion: '1.0.0',
    capabilities: '["configuration-v1","claim-expiry-v1"]',
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await tables.enrollments.insert({
    id: 3,
    identity: 'enrollment-fixture',
    mqttServerId: 2,
    hardwareId: 'fixture',
    secretHash: 'secret-hash',
    createdAt: now,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  await tables.configurationRevisions.insert({
    id: 1,
    controllerId: 7,
    revision: 1,
    state: 'applied',
    snapshot: JSON.stringify({ logicalChannels: [{ id: 'output', capabilities: ['output'] }] }),
    contentHash: 'hash',
    publishedAt: now,
  });
  const record = jest.fn().mockResolvedValue({ status: 'recorded' });
  const publish = jest.fn().mockResolvedValue(undefined);
  const provider = {
    availableProviders: jest.fn().mockResolvedValue([]),
    provision: jest.fn(),
    revoke: jest.fn().mockResolvedValue(undefined),
  };
  const callbacks = new Map<string, (message: PluginMqttMessage) => void | Promise<void>>();
  const context = createMock<PluginContext>({
    audit: { record },
    storage: { open: () => tables } as unknown as PluginContext['storage'],
    persistence: test.persistence,
    getMqttCredentialProvisioning: () => ({ ...provider, rotate: jest.fn() }),
    getMqttServerConfig: jest.fn().mockResolvedValue({}),
    mqtt: createMock<PluginContext['mqtt']>({
      publish,
      subscribe: jest.fn(async (_server, topic, callback) => {
        callbacks.set(topic, callback);
        return {
          unsubscribe: () => {
            callbacks.delete(topic);
          },
        };
      }),
    }),
  });
  const service = new WagoService(context);
  Object.assign(service, {
    storage: tables,
    controllers: tables.controllers,
    enrollments: tables.enrollments,
    revisions: tables.configurationRevisions,
    drafts: tables.configurationDrafts,
    settings: tables.settings,
  });
  jest
    .spyOn(service, 'getSettings')
    .mockResolvedValue({ id: 1, operationalPrefix: 'attraccess/wago', defaultMqttServerId: 2 });
  jest.spyOn(service as never, 'subscribeConfiguredServers').mockResolvedValue(undefined as never);
  const acknowledge = async (topic: string, payload: object) =>
    callbacks.get(topic)?.(createMock<PluginMqttMessage>({ payload: Buffer.from(JSON.stringify(payload)) }));
  const controller = () => tables.controllers.get(7);
  return { service, record, publish, provider, acknowledge, controller, tables };
}
const command = {
  channelId: 'output',
  action: 'set',
  value: true,
  expectedConfigurationRevision: 1,
  acknowledgementTimeoutSeconds: 1,
};

describe('real manual administration lifecycle boundaries', () => {
  afterEach(() => jest.useRealTimers());
  it('rejects a manual set command on a pulsed channel without publishing it', async () => {
    const h = await fixture();
    await h.tables.configurationRevisions.update(
      { id: 1 },
      {
        snapshot: JSON.stringify({
          logicalChannels: [{ id: 'output', capabilities: ['output', 'pulse'], pulse: { durationMs: 500 } }],
        }),
      },
    );
    await expect(h.service.manualCommand(7, command, principal)).rejects.toThrow(
      'Manual command does not match the applied configuration',
    );
    expect(h.publish).not.toHaveBeenCalled();
  });
  it.each(['accepted', 'rejected'])(
    'correlates actual manual command %s with bounded redacted result',
    async (status) => {
      const h = await fixture();
      let sent!: { id: string };
      h.publish.mockImplementation(async (_server, _topic, payload) => {
        sent = JSON.parse(payload);
        h.service['onCommandAcknowledgement'](
          7,
          Buffer.from(JSON.stringify({ id: sent.id, status, message: privateValue })),
        );
      });
      const result = await h.service.manualCommand(7, command, principal);
      expect(result).toMatchObject({
        commandId: sent.id,
        result: status === 'accepted' ? 'acknowledged' : 'rejected',
      });
      expect(h.record.mock.calls.map(([event]) => event.outcome)).toEqual([
        'attempted',
        status === 'accepted' ? 'succeeded' : 'failed',
      ]);
      expect(h.record.mock.calls[0][0].operationId).toBe(h.record.mock.calls[1][0].operationId);
      expect(h.record.mock.calls[1][0]).toMatchObject({
        principal,
        details: { commandId: sent.id, channelId: 'output', operation: 'set', result: result.result },
      });
      expect(JSON.stringify(h.record.mock.calls)).not.toContain(privateValue);
      expect(h.record.mock.calls[1][0].details).not.toHaveProperty('value');
      h.service.onModuleDestroy();
    },
  );
  it.each([false, true])(
    'bounds missing acknowledgement or stalled dispatch even after early acknowledgement (%p)',
    async (earlyAck) => {
      jest.useFakeTimers();
      const h = await fixture();
      h.publish.mockImplementation((_server, _topic, payload) => {
        if (earlyAck)
          h.service['onCommandAcknowledgement'](
            7,
            Buffer.from(JSON.stringify({ id: JSON.parse(payload).id, status: 'accepted' })),
          );
        return earlyAck ? new Promise(() => undefined) : Promise.resolve();
      });
      const result = h.service.manualCommand(7, command, principal);
      await jest.advanceTimersByTimeAsync(1001);
      await expect(result).resolves.toMatchObject({ result: 'timeout' });
      expect(h.record).toHaveBeenLastCalledWith(
        expect.objectContaining({ outcome: 'failed', details: expect.objectContaining({ result: 'timeout' }) }),
      );
      h.service.onModuleDestroy();
    },
  );
  it('does not label automatic flow execution as a manual command', async () => {
    const h = await fixture();
    h.publish.mockImplementation(async (_server, _topic, payload) => {
      const acknowledgement = { id: JSON.parse(payload).id, status: 'accepted' };
      h.service['onCommandAcknowledgement'](7, Buffer.from(JSON.stringify(acknowledgement)));
    });
    await h.service.executeCommand({ ...command, controllerId: 7 });
    expect(JSON.parse(h.publish.mock.calls.at(-1)?.[2])).not.toHaveProperty('source');
    expect(h.record).not.toHaveBeenCalled();
    h.service.onModuleDestroy();
  });
});

import { createWagoTestStorage } from '../storage/testing';
import { closeUnfinishedSetups } from './upgrade';

const row = (state: string, over: Record<string, unknown> = {}) => ({
  hardwareId: `cc100-${state}`,
  mqttServerId: 1,
  targetHost: '10.99.0.7',
  hostKeyFingerprint: 'SHA256:fixture',
  firmwareBaseline: '31',
  state,
  auditLog: '[]',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

describe('setups an earlier Attraccess left unfinished', () => {
  it.each([
    ['awaiting_delivery', {}, 'failed', false],
    ['delivering', {}, 'failed', false],
    ['delivering', { dockerProvisionToken: 'token' }, 'failed', true],
    ['delivery_failed', { deliveryToken: 'token' }, 'failed', true],
    ['awaiting_claim', {}, 'failed', true],
    ['revoked', {}, 'stopped', false],
  ])('closes %s %j as %s, and only calls the controller unchanged when it is', async (state, over, after, changed) => {
    const { tables } = createWagoTestStorage();
    const { id } = await tables.commissioningSessions.insert(row(state, over) as never);
    await closeUnfinishedSetups({ logger: { warn: jest.fn() } } as never, tables, {} as never);
    const closed = await tables.commissioningSessions.get(id);
    expect(closed?.state).toBe(after);
    expect(!!closed?.erasedAt).toBe(changed);
  });

  it('names the reason, and revokes the enrollment that was never used', async () => {
    const { tables } = createWagoTestStorage();
    const revokeEnrollmentById = jest.fn().mockRejectedValue(new Error('broker unavailable'));
    const { id } = await tables.commissioningSessions.insert(
      row('awaiting_discovery', { enrollmentId: 5, pairingCode: 'sealed' }) as never,
    );
    const logger = { warn: jest.fn() };
    await closeUnfinishedSetups({ logger } as never, tables, { revokeEnrollmentById } as never);
    expect(revokeEnrollmentById).toHaveBeenCalledWith(5);
    expect(logger.warn).toHaveBeenCalled();
    const closed = await tables.commissioningSessions.get(id);
    expect(closed).toMatchObject({ state: 'failed', pairingCode: null });
    expect(JSON.parse(closed?.failure ?? '')).toMatchObject({ code: 'interrupted-by-update', step: 'check' });
  });

  it('asks nobody to repeat a setup whose controller another setup finished', async () => {
    const { tables } = createWagoTestStorage();
    const done = await tables.commissioningSessions.insert(row('completed', { hardwareId: 'cc100-door' }) as never);
    const open = await tables.commissioningSessions.insert(row('delivering', { hardwareId: 'cc100-door' }) as never);
    await closeUnfinishedSetups({ logger: { warn: jest.fn() } } as never, tables, {} as never);
    expect(await tables.commissioningSessions.get(open.id)).toMatchObject({ state: 'stopped', failure: null });
    expect((await tables.commissioningSessions.get(done.id))?.state).toBe('completed');
  });
});

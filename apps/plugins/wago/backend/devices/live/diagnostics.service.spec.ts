import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { WagoService } from '../../controllers/service';
import { controlNode, hostDataWithFlows } from '../../persistence.test-utils';
import { controllerRow, revisionRow } from '../../rows.test-utils';
import { createWagoTestStorage } from '../../storage/testing';
import { WagoDiagnosticsService } from './diagnostics.service';

const NOW = new Date('2026-09-05T12:00:00.000Z');
const STREAM = '11111111-1111-4111-8111-111111111111';
const HASH = 'a'.repeat(64);
const io = { id: 'io', capabilities: ['input', 'output', 'measurement'] };
const snapshot = (logicalChannels: object[] = [io]) =>
  JSON.stringify({ version: 1, physicalPoints: [], logicalChannels });

async function setup(controller: Record<string, unknown> = {}) {
  const storage = createWagoTestStorage();
  await storage.tables.controllers.insert(
    controllerRow({ id: 1, trustState: 'claimed', hardwareId: 'cc100', capabilities: '[]', ...controller }),
  );
  await storage.tables.configurationRevisions.insert(
    revisionRow({ controllerId: 1, revision: 2, state: 'applied', snapshot: snapshot(), contentHash: HASH }),
  );
  const query = jest.fn().mockResolvedValue([]);
  const context = {
    storage: storage.storage,
    persistence: storage.persistence,
    hostData: hostDataWithFlows(query),
    logger: { warn: jest.fn() },
  } as unknown as PluginContext;
  const wago = new WagoService(context);
  const service = new WagoDiagnosticsService(context, wago);
  const sequences: Record<string, number> = {};
  const send = (kind: string, body: Record<string, unknown> = {}) =>
    wago.values.ingest(
      1,
      kind,
      Buffer.from(
        JSON.stringify({
          streamId: STREAM,
          sequence: (sequences[kind] = (sequences[kind] ?? 0) + 1),
          timestamp: new Date().toISOString(),
          ...body,
        }),
      ),
    );
  const state = (body: Record<string, unknown> = {}) =>
    send('state', {
      connected: true,
      revision: 2,
      contentHash: HASH,
      inputs: { io: true },
      outputs: { io: false },
      ...body,
    });
  const measure = () => send('measurements', { channelId: 'io', value: 5000, unit: 'milliwatt', kind: 'live' });
  const get = () => service.get(1);
  const samples = async () => (await get()).channels[0].samples;
  return { tables: storage.tables, query, wago, service, send, state, measure, get, samples };
}

beforeEach(() => jest.useFakeTimers().setSystemTime(NOW));
afterEach(() => jest.useRealTimers());

describe('controller live view', () => {
  it('shows the current values of the applied channels and the outputs held by hand', async () => {
    const { state, measure, get } = await setup();
    state({ manualOutputChannelIds: ['io', 'gone'] });
    measure();
    expect(await get()).toMatchObject({
      connectivity: 'online',
      manualOutputChannelIds: ['io'],
      configuration: { appliedRevision: 2, publishedRevision: 2, revisionMismatch: false, rejected: false },
      channels: [
        {
          id: 'io',
          current: true,
          fault: null,
          samples: [
            { kind: 'input', value: true, current: true },
            { kind: 'output', value: false, current: true },
            { kind: 'measurement', value: 5000, unit: 'milliwatt', current: true },
          ],
        },
      ],
    });
  });

  it('is only alive after a heartbeat, without values', async () => {
    const { send, get } = await setup();
    send('heartbeat');
    expect(await get()).toMatchObject({ connectivity: 'online', channels: [{ current: false, samples: [] }] });
  });

  it('keeps an unchanged measurement current across the 30 s between its repeats', async () => {
    const { send, state, measure, samples } = await setup();
    state();
    measure();
    for (let second = 10; second <= 120; second += 10) {
      jest.setSystemTime(NOW.getTime() + second * 1000);
      send('heartbeat');
      state();
      if (second % 30 === 0) measure();
      expect((await samples())[2]).toMatchObject({ current: true });
    }
  });

  it.each([
    ['the controller says it disconnects', { connected: false }, 'disconnected'],
    ['another revision runs', { revision: 3 }, 'online'],
    ['other content runs', { contentHash: 'b'.repeat(64) }, 'online'],
    ['the hardware is unavailable', { readiness: { hardwareAvailable: false } }, 'online'],
  ])('counts no value when %s', async (_name, body, connectivity) => {
    const { state, get } = await setup();
    state({ manualOutputChannelIds: ['io'], ...body });
    const result = await get();
    expect(result.connectivity).toBe(connectivity);
    expect(result.channels[0].current).toBe(false);
  });

  it.each([
    ['has a fault', { compatibilityError: null }, true],
    ['runs an incompatible runtime', { compatibilityError: 'old' }, false],
    ['is not claimed', { trustState: 'untrusted' }, false],
  ])('counts no value while the controller %s', async (_name, controller, faulty) => {
    const { state, send, get } = await setup(controller);
    state();
    if (faulty) send('faults', { channelId: 'io', code: 'device_write_failed', message: 'SECRET' });
    const result = await get();
    expect(result.channels[0].samples.map(({ current }) => current)).toEqual([false, false]);
    expect(result.channels[0].fault?.code).toBe(faulty ? 'device_write_failed' : undefined);
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });

  it('drops values a newer state leaves out, and everything while silent', async () => {
    const { state, samples, get } = await setup();
    state();
    state({ inputs: {}, outputs: {} });
    expect(await samples()).toEqual([]);
    state();
    jest.advanceTimersByTime(90_001);
    expect(await get()).toMatchObject({ connectivity: 'stale', channels: [{ current: false }] });
  });

  it('keeps the applied mapping after a rejected apply and shows only safe rejection details', async () => {
    const { tables, query, state, get } = await setup();
    state();
    await tables.configurationRevisions.insert(
      revisionRow({
        controllerId: 1,
        revision: 3,
        state: 'rejected',
        snapshot: snapshot([]),
        rejectionErrors: JSON.stringify([
          { path: '$.logicalChannels[0].pulse', code: 'invalid_duration', message: 'SECRET' },
          { path: '$.SECRET', code: 'SECRET' },
          { path: 'snapshot', code: 'outputs_busy', message: 'SECRET' },
        ]),
      }),
    );
    query.mockResolvedValue([controlNode('node', { parts: ['io'], action: 'set' }, { resourceId: 1 })]);
    const result = await get();
    expect(result.references).toEqual([{ channelId: 'io' }]);
    expect(result.channels[0].current).toBe(true);
    expect(result.configuration).toMatchObject({
      rejected: true,
      revisionMismatch: false,
      rejectionErrors: [
        { path: '$.logicalChannels[0].pulse', code: 'invalid_duration' },
        { path: '$', code: 'validation_error' },
        { path: 'snapshot', code: 'outputs_busy' },
      ],
    });
  });

  it('lists disabled channels separately, without samples', async () => {
    const { tables, state, get } = await setup();
    await tables.configurationRevisions.update(
      { controllerId: 1 },
      {
        snapshot: snapshot([
          { ...io, enabled: false },
          { ...io, id: 'toString' },
        ]),
      },
    );
    state();
    const result = await get();
    expect(result.disabledChannels).toEqual([{ id: 'io', availability: 'disabled' }]);
    expect(result.channels).toEqual([{ id: 'toString', samples: [], current: false, fault: null }]);
  });

  it('returns a missing controller as not found', async () => {
    const { service } = await setup();
    await expect(service.get(2)).rejects.toThrow('WAGO controller not found');
  });
});

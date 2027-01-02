import { controller, createWagoServiceFixture } from '../wago-service.test-fixture';
import type { WagoController } from './entity';
import type { WagoService } from './service';

const STREAM = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

describe('a heartbeat of a controller', () => {
  const services: WagoService[] = [];
  afterEach(() => services.splice(0).forEach((service) => service.onModuleDestroy()));

  /** A server that just started: it knows the stored row, and has heard nothing from the controller yet. */
  async function started(row: Partial<WagoController> = {}) {
    const stored = { ...controller(), trustState: 'claimed' as const, ...row };
    const { service, test } = await createWagoServiceFixture(services, [stored]);
    const hear = (values: object, topicHardwareId = stored.hardwareId) =>
      service['inbound'].onHeartbeat(
        topicHardwareId,
        Buffer.from(
          JSON.stringify({
            hardwareId: stored.hardwareId,
            protocolVersion: '1.0.0',
            runtimeVersion: '2.0.0',
            capabilities: ['claim', 'heartbeat', 'configuration-v1'],
            ...values,
          }),
        ),
      );
    return { stored, service, hear, row: () => test.rows('controllers')[0] };
  }

  it('is recorded when it is newer than the last one, and ignored when it is older', async () => {
    const { stored, hear, row } = await started({ lastHeartbeatAt: ago(20_000), lastSeenAt: ago(20_000) });
    await hear({ timestamp: ago(40_000), streamId: STREAM, sequence: 1 });
    expect(row()).toEqual(stored);
    const timestamp = ago(5_000);
    await hear({ timestamp, streamId: STREAM, sequence: 2 });
    expect(row()).toMatchObject({ lastHeartbeatAt: timestamp, runtimeVersion: '2.0.0' });
    await hear({ timestamp: ago(6_000), streamId: STREAM, sequence: 3, runtimeVersion: '1.9.0' });
    expect(row()).toMatchObject({ lastHeartbeatAt: timestamp, runtimeVersion: '2.0.0' });
  });

  it('of a runtime without timestamps is ordered by its sequence', async () => {
    const { stored, hear, row } = await started({ lastSequence: '4' });
    await hear({ sequence: 3 });
    expect(row()).toEqual(stored);
    await hear({ sequence: 5 });
    expect(row()).toMatchObject({ lastSequence: '5', runtimeVersion: '2.0.0' });
  });

  it('that names another controller than its topic changes nothing', async () => {
    const { stored, service, hear, row } = await started();
    await hear({ hardwareId: 'cc100-02' });
    await hear({}, 'cc100-02');
    expect(row()).toEqual(stored);
    expect(service.values.heartbeatAt(stored.id)).toBeUndefined();
  });

  it('is no sign of life of a controller that is not registered', async () => {
    const { stored, service, hear, row } = await started({ trustState: 'untrusted' });
    await hear({ timestamp: ago(0), streamId: STREAM, sequence: 1 });
    expect(row()).toEqual(stored);
    expect(service.values.heartbeatAt(stored.id)).toBeUndefined();
  });
});

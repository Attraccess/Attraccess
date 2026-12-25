// The broker did not answer a publish in time, but may have delivered it: nothing is taken for undelivered, and the
// next try sends the same again.
import { fixture, snapshot } from './configuration-editor.fixture.test-utils';
import type { WagoService } from './controllers/service';
import { controller, createWagoServiceFixture } from './wago-service.test-fixture';

const timedOut = () => Object.assign(new Error('no answer'), { name: 'MqttAcknowledgementTimeoutError' });
const image = `sha256:${'a'.repeat(64)}`;

describe('a publish the broker does not answer in time', () => {
  const services: WagoService[] = [];
  afterEach(() => services.splice(0).forEach((service) => service.onModuleDestroy()));

  it('leaves a configuration pending, and the next try publishes the same revision', async () => {
    const { service, revisions, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    mqtt.publish.mockRejectedValueOnce(timedOut());
    await expect(service.publishDraft(1)).rejects.toThrow('no answer');
    expect(await revisions.all()).toEqual([expect.objectContaining({ revision: 1, state: 'pending' })]);

    await service.reviewDraft(1);
    await expect(service.publishDraft(1)).resolves.toMatchObject({ revision: 1, state: 'published' });
    expect(await revisions.count()).toBe(1);
    const [first, second] = mqtt.publish.mock.calls;
    expect(second).toEqual(first);
  });

  it('takes the report of a configuration that arrived all the same', async () => {
    const { service, revisions, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    mqtt.publish.mockRejectedValueOnce(timedOut());
    await expect(service.publishDraft(1)).rejects.toThrow('no answer');
    const { revision, contentHash } = await revisions.first();
    const report = Reflect.get(service, 'onConfigurationReported') as (id: number, payload: Buffer) => Promise<void>;
    await report.call(service, 1, Buffer.from(JSON.stringify({ revision, contentHash, errors: [] })));
    expect(await revisions.first()).toMatchObject({ revision: 1, state: 'applied' });
  });

  it.each([1, 2])('keeps commands blocked after publish %s of a runtime policy until a retry', async (failed) => {
    const { service, context, tables } = await createWagoServiceFixture(services, [
      { ...controller(), trustState: 'claimed' },
    ]);
    service.registerRuntimeStatusHandler(() => undefined);
    await tables.configurationRevisions.insert({
      controllerId: 1,
      revision: 1,
      snapshot: '{}',
      contentHash: 'hash',
      state: 'published',
      publishedAt: '2026-01-01T00:00:00.000Z',
    });
    const publish = jest.mocked(context.mqtt.publish);
    if (failed === 2) publish.mockResolvedValueOnce(undefined);
    publish.mockRejectedValueOnce(timedOut());
    await expect(service.setRuntimePolicy(1, image, image, 'boot-token')).rejects.toThrow('no answer');
    expect(service.isRuntimeUpdateRequired(1)).toBe(true);
    publish.mockClear();
    await service.setRuntimePolicy(1, image, image, 'boot-token');
    expect(publish).toHaveBeenCalledTimes(2);
    expect(service.isRuntimeUpdateRequired(1)).toBe(false);
  });
});

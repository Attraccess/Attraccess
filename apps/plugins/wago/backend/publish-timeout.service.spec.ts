// The broker did not answer a publish in time, but may have delivered it: nothing is taken for undelivered, and the
// next try sends the same again.
import { fixture, snapshot } from './configuration-editor.fixture.test-utils';
import type { WagoService } from './controllers/service';

const timedOut = () => Object.assign(new Error('no answer'), { name: 'MqttAcknowledgementTimeoutError' });

describe('a publish the broker does not answer in time', () => {
  const services: WagoService[] = [];
  afterEach(() => services.splice(0).forEach((service) => service.onModuleDestroy()));

  it('leaves a configuration pending, and the next try publishes the same revision', async () => {
    const { service, revisions, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    mqtt.publish.mockRejectedValueOnce(timedOut());
    await expect(service.applyDraft(1)).rejects.toThrow('no answer');
    expect(await revisions.all()).toEqual([expect.objectContaining({ revision: 1, state: 'pending' })]);

    await expect(service.applyDraft(1)).resolves.toMatchObject({
      status: 'applied',
      revision: { revision: 1, state: 'published' },
    });
    expect(await revisions.count()).toBe(1);
    const [first, second] = mqtt.publish.mock.calls;
    expect(second).toEqual(first);
  });

  it('takes the report of a configuration that arrived all the same', async () => {
    const { service, revisions, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    mqtt.publish.mockRejectedValueOnce(timedOut());
    await expect(service.applyDraft(1)).rejects.toThrow('no answer');
    const { revision, contentHash } = await revisions.first();
    const report = Reflect.get(service['publications'], 'onConfigurationReported') as (
      id: number,
      payload: Buffer,
    ) => Promise<void>;
    await report.call(service['publications'], 1, Buffer.from(JSON.stringify({ revision, contentHash, errors: [] })));
    expect(await revisions.first()).toMatchObject({ revision: 1, state: 'applied' });
  });
});

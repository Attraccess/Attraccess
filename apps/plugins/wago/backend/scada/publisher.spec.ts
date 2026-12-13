import type { PluginScadaTarget } from '@attraccess/plugins-backend-sdk';
import type { WagoControllerSummary } from '../controllers/model';
import { toWagoFlowNode } from '../devices/flow-nodes';
import { controlNode } from '../persistence.test-utils';
import { WagoScadaPublisher } from './publisher';
import { wagoScadaPublications } from './publications';

const controller = (changes: Partial<WagoControllerSummary>) =>
  ({
    id: 1,
    hardwareId: 'cc100-hw',
    name: 'Cabinet',
    trustState: 'claimed',
    runtimeVersion: '1.2.0',
    connectivity: 'online',
    ...changes,
  }) as WagoControllerSummary;

const node = (resourceId: number | null, controllerId: number) =>
  toWagoFlowNode(controlNode(`n${resourceId}-${controllerId}`, { controllerId, parts: ['relay'] }, { resourceId }));

describe('WAGO SCADA publications', () => {
  it('publishes each claimed controller as a device with its status', () => {
    const [device] = wagoScadaPublications([controller({ connectivity: 'stale' })], []);
    expect(device.target).toEqual({ deviceKey: 'cc100-1' });
    expect(device.metrics.map((metric) => [metric.name, metric.type, metric.personal])).toEqual([
      ['Info/Name', 'String', false],
      ['Online', 'Boolean', false],
      ['Connectivity', 'String', false],
      ['RuntimeVersion', 'String', false],
    ]);
    expect(device.values).toEqual({
      'Info/Name': 'Cabinet',
      Online: false,
      Connectivity: 'stale',
      RuntimeVersion: '1.2.0',
    });
  });

  it('leaves out an unknown runtime version and controllers that only announced themselves', () => {
    const publications = wagoScadaPublications(
      [
        controller({ runtimeVersion: null as never }),
        controller({ id: 2, name: null as never, trustState: 'untrusted', connectivity: 'untrusted' }),
      ],
      [node(9, 2)],
    );
    expect(publications).toHaveLength(1);
    expect(publications[0].metrics.map((metric) => metric.name)).not.toContain('RuntimeVersion');
  });

  it('marks the resources a controller drives, online only while all of theirs are', () => {
    const publications = wagoScadaPublications(
      [controller({}), controller({ id: 2, connectivity: 'runtime_update' })],
      [node(5, 1), node(5, 1), node(6, 1), node(6, 2), node(null, 1), node(7, 99)],
    );
    expect(publications.slice(2).map((publication) => [publication.target, publication.values])).toEqual([
      [{ resourceId: 5 }, { ControllerOnline: true }],
      [{ resourceId: 6 }, { ControllerOnline: false }],
    ]);
  });
});

describe('WagoScadaPublisher', () => {
  const setUp = (declared: PluginScadaTarget[] = []) => {
    let controllers = [controller({})];
    const scada = {
      define: jest.fn(),
      set: jest.fn(),
      remove: jest.fn(),
      list: jest.fn().mockResolvedValue(declared),
    };
    const context = {
      scada,
      hostData: { flows: { findNodes: jest.fn().mockResolvedValue([node(5, 1)]) } },
      logger: { warn: jest.fn() },
    };
    const publisher = new WagoScadaPublisher(context as never, { list: async () => controllers } as never);
    return { publisher, scada, context, change: (next: WagoControllerSummary[]) => (controllers = next) };
  };

  it('writes changes only, refreshes now and then, and removes what is gone', async () => {
    // A resource an earlier run published, which no flow drives any more.
    const { publisher, scada, change } = setUp([{ resourceId: 42 }]);
    await publisher.publish(100_000);
    expect(scada.set).toHaveBeenCalledWith({ deviceKey: 'cc100-1' }, expect.objectContaining({ Online: true }));
    expect(scada.set).toHaveBeenCalledWith({ resourceId: 5 }, { ControllerOnline: true });
    expect(scada.remove.mock.calls).toEqual([[{ resourceId: 42 }]]);

    scada.set.mockClear();
    await publisher.publish(105_000);
    expect(scada.set).not.toHaveBeenCalled();

    await publisher.publish(170_000);
    expect(scada.set).toHaveBeenCalledTimes(2);

    scada.remove.mockClear();
    change([]);
    await publisher.publish(175_000);
    expect(scada.remove.mock.calls).toEqual([[{ deviceKey: 'cc100-1' }], [{ resourceId: 5 }]]);
  });

  it('logs an outage once and tries again', async () => {
    const { publisher, scada, context } = setUp();
    scada.list.mockRejectedValueOnce(new Error('host not ready')).mockRejectedValueOnce(new Error('host not ready'));
    await publisher.publish(100_000);
    await publisher.publish(105_000);
    expect(context.logger.warn).toHaveBeenCalledTimes(1);
    await publisher.publish(110_000);
    expect(scada.define).toHaveBeenCalled();
  });
});

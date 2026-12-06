import { HttpException, NotFoundException } from '@nestjs/common';
import { SidecarRequestError } from '../client/errors';
import {
  ADMIN,
  createMatterHarness,
  endpoint,
  health,
  node,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';

const status = (error: unknown) => {
  const http = error as HttpException;
  return [http.getStatus(), (http.getResponse() as { code: string }).code];
};

describe('live device reads', () => {
  let h: MatterHarness;
  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [
      node('5'),
      node('9', {
        endpoints: [
          endpoint(0, [0x0028]),
          endpoint(2, [0x0006, 0x0039], {
            label: 'Left lamp',
            labelWritable: true,
            bridged: {
              uniqueId: 'B-2',
              nodeLabel: 'Left lamp',
              vendorName: 'Lamps',
              productName: 'Bulb',
              serialNumber: null,
              reachable: false,
            },
          }),
        ],
      }),
    ];
  });
  afterEach(() => h.close());

  it('lists exactly the devices the sidecar has, with their unique ID, name and derived health', async () => {
    h.fake.health.set('9', health('9', { state: 'faulted', fault: 'lock_jammed' }));
    const list = await h.reads.list();
    expect(list.fabricId).toBe('4242');
    expect(list.nodes.map((entry) => entry.nodeId)).toEqual(['5', '9']);
    expect(list.nodes[0]).toMatchObject({
      nodeLabel: 'Plug 5',
      identity: { uniqueId: 'U-5' },
      endpointCount: 2,
      health: { state: 'reachable' },
    });
    expect(list.nodes[1].health).toMatchObject({ state: 'faulted', fault: { code: 'lock_jammed' } });

    h.fake.nodes = h.fake.nodes.slice(0, 1);
    expect((await h.reads.list()).nodes).toHaveLength(1);
  });

  it('stores nothing about the devices it reads', async () => {
    await h.reads.list();
    await h.reads.detail('5');
    await h.state.read('5', 1);
    for (const table of Object.values(h.tables)) expect(await table.find()).toEqual([]);
  });

  it('serves detail and parts by node ID and endpoint number, with bridged facts and own labels', async () => {
    const detail = await h.reads.detail('9');
    expect(detail.fabricId).toBe('4242');
    expect(detail.endpoints[1]).toMatchObject({
      endpointId: 2,
      label: 'Left lamp',
      labelWritable: true,
      bridged: { uniqueId: 'B-2' },
    });
    // The bridge reports the device behind it unreachable: its commands are not available.
    expect(detail.endpoints[1].profiles[0].commands.every((command) => command.reason === 'unreachable')).toBe(true);
  });

  it('serves the current attribute values and capabilities live', async () => {
    h.fake.attributes.set('5', [{ endpointId: 1, clusterId: 6, attributeId: 0, value: true }]);
    const view = await h.state.read('5', 1);
    expect(view.states).toEqual([
      expect.objectContaining({ stateKey: 'onOff.onOff', freshness: 'fresh', command: { state: 'none' } }),
    ]);
    expect(view.states[0].reported.value).toBe(true);
    expect(view.capabilities.find((capability) => capability.key === 'onOff')).toBeDefined();

    h.fake.health.set('5', health('5', { state: 'unreachable' }));
    h.fake.attributes.set('5', [{ endpointId: 1, clusterId: 6, attributeId: 0, value: false }]);
    const later = await h.state.read('5', 1);
    expect(later.states[0]).toMatchObject({ freshness: 'stale', reported: { value: false } });
    await expect(h.state.read('5', 7)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('shows no data while the sidecar is unavailable or paused, and says why', async () => {
    h.fake.storageAttached = false;
    await expect(h.reads.list().catch(status)).resolves.toEqual([503, 'storage_unavailable']);
    h.fake.setState('degraded');
    await expect(h.reads.list().catch(status)).resolves.toEqual([503, 'sidecar_unavailable']);
    h.fake.setState('connected');
    h.fake.storageAttached = true;
    await expect(h.reads.detail('77').catch(status)).resolves.toEqual([404, 'not_found']);
  });

  describe('the device name', () => {
    it('is written to the device and audited with both names', async () => {
      await expect(h.labels.write('5', { endpointId: 0, label: 'Drill press' }, ADMIN)).resolves.toMatchObject({
        label: 'Drill press',
      });
      expect(h.fake.sent('nodes.label.write')).toEqual([
        expect.objectContaining({ params: { nodeId: '5' }, body: { endpointId: 0, label: 'Drill press' } }),
      ]);
      expect((await h.reads.list()).nodes[0].nodeLabel).toBe('Drill press');
      expect(h.last('matter.node_label_changed')?.details).toMatchObject({
        nodeLabel: 'Drill press',
        previousNodeLabel: 'Plug 5',
        subjectLabel: 'Drill press (Acme Plug, node 5)',
      });
    });

    it('tells an open history that an entry about the device was recorded', async () => {
      const signals: unknown[] = [];
      const subscription = h.bus.changes.subscribe((change) => signals.push(change));
      await h.labels.write('5', { endpointId: 0, label: 'Drill press' }, ADMIN);
      subscription.unsubscribe();
      expect(signals).toContainEqual({ kind: 'history', nodeId: '5' });
    });

    it.each(['label_not_writable', 'label_rejected', 'device_unreachable'] as const)(
      'records nothing when the write fails with %s, and keeps the code',
      async (code) => {
        h.fake.handlers['nodes.label.write'] = () => {
          throw new SidecarRequestError('No.', { code });
        };
        await expect(h.labels.write('5', { endpointId: 1, label: 'x' }, ADMIN).catch(status)).resolves.toEqual([
          409,
          code,
        ]);
        expect(h.actions()).toEqual([]);
      },
    );
  });
});

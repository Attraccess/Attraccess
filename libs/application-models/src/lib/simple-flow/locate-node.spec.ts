import { simpleFlowCardOfNode, toGraph } from './index';
import type { SimpleFlowConfig } from './simple-flow-config';

const device = (deviceId: string, part: string) => ({
  provider: 'custom',
  deviceId,
  part,
  start: { action: 'on', args: {} },
  end: { action: 'off', args: {} },
});
const config: SimpleFlowConfig = {
  devices: [device('a', 'main'), device('a', 'second'), device('b', 'main')],
  healthMonitoring: true,
};
const graph = toGraph(config);
const idOf = (predicate: (data: Record<string, unknown>, type: string) => boolean) =>
  graph.nodes.filter(({ type, data }) => predicate((data ?? {}) as Record<string, unknown>, type)).map(({ id }) => id);

describe('the card of a node of the wizard', () => {
  it('is the device and part of a start or end control', () => {
    const controls = idOf((data, type) => type === 'output.device.control' && data.deviceId === 'a');
    expect(controls).toHaveLength(4);
    const cards = controls.map((id) => simpleFlowCardOfNode(graph, id));
    expect(cards).toEqual(
      expect.arrayContaining([
        { provider: 'custom', deviceId: 'a', part: 'main' },
        { provider: 'custom', deviceId: 'a', part: 'second' },
      ]),
    );
  });

  it('is the device for its health trigger and health state nodes, not a part', () => {
    const health = idOf(
      (data, type) =>
        (type === 'input.device.health-changed' || type === 'output.resource.health.set') &&
        (data.deviceId === 'b' || String(data.identifier).endsWith(':b')),
    );
    expect(health).toHaveLength(4);
    for (const id of health)
      expect(simpleFlowCardOfNode(graph, id)).toEqual({ provider: 'custom', deviceId: 'b', part: null });
  });

  it('is nothing for a node the wizard has no card for, or one that does not exist', () => {
    const trigger = idOf((_data, type) => type === 'input.resource.usage.started')[0];
    expect(simpleFlowCardOfNode(graph, trigger)).toBeNull();
    expect(simpleFlowCardOfNode(graph, 'gone')).toBeNull();
  });
});

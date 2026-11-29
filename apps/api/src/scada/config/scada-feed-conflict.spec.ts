import { scadaFeedConflict, type ScadaFeedEndpoint } from './scada-feed-conflict';

const endpoint = (
  server: Partial<ScadaFeedEndpoint['server']> = {},
  groupId = 'Attraccess',
  edgeNodeId = 'workshop',
): ScadaFeedEndpoint => ({
  server: { name: 'Other', host: 'broker.local', port: 1883, clientId: null, ...server },
  groupId,
  edgeNodeId,
});

describe('scadaFeedConflict', () => {
  it('refuses the same node identity on one broker, also under another client id', () => {
    expect(scadaFeedConflict(endpoint({ host: 'Broker.Local' }), [endpoint({ clientId: 'second' })])).toBe(
      'The SCADA feed of MQTT server "Other" already publishes this group ID and edge node ID to the same broker. Choose another edge node ID.',
    );
  });

  it('refuses another group whose edge node id gives the same MQTT client id', () => {
    expect(scadaFeedConflict(endpoint({}, 'Second'), [endpoint()])).toContain('"attraccess-spb-workshop"');
  });

  it.each([
    ['another broker', endpoint({ host: 'elsewhere' })],
    ['another port', endpoint({ port: 8883 })],
    ['another edge node', endpoint({}, 'Attraccess', 'hall-2')],
    ['another group and client id', endpoint({ clientId: 'second' }, 'Second')],
  ])('allows %s', (_what, other) => {
    expect(scadaFeedConflict(endpoint(), [other])).toBeNull();
  });
});

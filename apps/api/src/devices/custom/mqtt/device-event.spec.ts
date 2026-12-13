import { CustomDeviceDefinitionSchema } from '@attraccess/application-models';
import { BROKER } from '../testing/custom-device-rig.test-fixture';
import { FakeMqttBroker } from '../testing/fake-mqtt-broker.test-fixture';
import { eventOf } from './device-event';
import type { TopicMessage } from './mqtt-topics.service';

const DEEP = `{"list":${'['.repeat(20_000)}${']'.repeat(20_000)},"action":"press"}`;

describe('eventOf', () => {
  const event = (match: { path: string; value: string } | null, includeRetained = false) =>
    CustomDeviceDefinitionSchema.parse({
      connections: [{ id: 'broker', kind: 'mqtt', serverId: BROKER }],
      events: [{ key: 'button', name: 'Button', connectionId: 'broker', topic: 'plug/#', match, includeRetained }],
    }).events[0];

  /** As it arrives from the broker. */
  const message = (text: string): TopicMessage => {
    const broker = new FakeMqttBroker(BROKER);
    const heard: TopicMessage[] = [];
    broker.topics().listen(BROKER, 'plug/#', null, (given) => void heard.push(given));
    broker.send(BROKER, 'plug/button', text);
    return heard[0];
  };

  it('counts what has the value, as text', () => {
    const given = message('{"action":"press","count":2,"pair":[1,2]}');
    expect(eventOf(event({ path: 'action', value: 'press' }), given)).toMatchObject({
      event: 'button',
      data: { topic: 'plug/button', payload: { action: 'press', count: 2 } },
    });
    expect(eventOf(event({ path: 'count', value: '2' }), given)).not.toBeNull();
    expect(eventOf(event({ path: 'pair', value: '[1,2]' }), given)).not.toBeNull();
    expect(eventOf(event({ path: 'action', value: 'hold' }), given)).toBeNull();
    expect(eventOf(event({ path: 'action', value: 'press' }), message('press'))).toBeNull();
    expect(eventOf(event({ path: '', value: 'press' }), message('press'))).not.toBeNull();
  });

  it('survives JSON that nests thousands of levels deep', () => {
    const given = message(DEEP);
    expect(eventOf(event({ path: 'list', value: '[]' }), given)).toBeNull();
    expect(eventOf(event({ path: 'action', value: 'press' }), given)).not.toBeNull();
    // A flow writes the data of an event down, which such a value does not allow.
    const occurrence = eventOf(event(null), given);
    expect(occurrence?.data).toEqual({ topic: 'plug/button', payload: DEEP });
    expect(() => JSON.stringify(occurrence)).not.toThrow();
  });
});

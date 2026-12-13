import { BROKER } from '../testing/custom-device-rig.test-fixture';
import { FakeMqttBroker } from '../testing/fake-mqtt-broker.test-fixture';
import type { MqttTopicsService, TopicMessage } from './mqtt-topics.service';

const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('MqttTopicsService', () => {
  let broker: FakeMqttBroker;
  let topics: MqttTopicsService;
  let heard: TopicMessage[];
  const hear = (message: TopicMessage) => void heard.push(message);

  beforeEach(() => {
    broker = new FakeMqttBroker(BROKER);
    topics = broker.topics();
    heard = [];
  });

  it('remembers the last message of a topic while somebody listens', async () => {
    const [first, second] = [topics.listen(BROKER, 'a/b', null, hear), topics.listen(BROKER, 'a/#', 1, hear)];
    broker.send(BROKER, 'a/b', '1');
    expect(heard.map(({ text }) => text)).toEqual(['1', '1']);
    expect(topics.last(BROKER, 'a/b')).toMatchObject({ payload: 1, text: '1', retained: false });
    first();
    first();
    expect(topics.last(BROKER, 'a/b')).not.toBeNull();
    second();
    expect(topics.last(BROKER, 'a/b')).toBeNull();
    expect(broker.filters(BROKER)).toEqual([]);
  });

  it('never lets a kept message replace a newer one, and forgets both with the connection', async () => {
    broker.send(BROKER, 'a/b', 'old', true);
    topics.listen(BROKER, 'a/b', null, hear);
    broker.send(BROKER, 'a/b', 'new');
    await settled();
    expect(heard.map(({ text }) => text)).toEqual(['new']);
    expect(topics.kept(BROKER, 'a/+')).toEqual([]);
    broker.disconnect(BROKER);
    expect(topics.last(BROKER, 'a/b')).toBeNull();
    broker.reconnect(BROKER);
    await settled();
    expect(topics.kept(BROKER, 'a/+')).toMatchObject([{ text: 'old', retained: true, repeated: false }]);
  });

  it('asks for the kept message when somebody else subscribed first, and once more on request', async () => {
    broker.send(BROKER, 'a/b', 'kept', true);
    await broker.client.subscribe(BROKER, 'a/b');
    await settled();
    topics.listen(BROKER, 'a/b', null, hear);
    await settled();
    expect(heard).toMatchObject([{ text: 'kept', retained: true, repeated: false }]);
    topics.repeat(BROKER, 'a/b');
    await settled();
    expect(heard[1]).toMatchObject({ text: 'kept', repeated: true });
  });

  it('tells connections made and lost, and opens them', () => {
    const told: boolean[] = [];
    const release = topics.onConnection(BROKER, (connected) => void told.push(connected));
    expect(broker.connects).toEqual([[BROKER, true]]);
    broker.disconnect(BROKER);
    broker.reconnect(BROKER);
    release();
    broker.disconnect(BROKER);
    expect(told).toEqual([false, true]);
  });
});

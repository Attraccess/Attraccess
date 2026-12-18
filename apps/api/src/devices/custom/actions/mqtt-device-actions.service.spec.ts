import type { MqttDeviceDefinitionInput } from '@attraccess/application-models';
import type { DeviceActionResult, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { MqttMessageEvent } from '../../../mqtt/mqtt-message.event';
import { eventually } from '../../testing/device-flow-rig.test-fixture';
import { BROKER, CustomDeviceRig } from '../testing/custom-device-rig.test-fixture';

type ActionInput = NonNullable<MqttDeviceDefinitionInput['actions']>[number];

describe('the actions of an MQTT device', () => {
  let rig: CustomDeviceRig;

  beforeEach(() => {
    rig = new CustomDeviceRig();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rig.stop();
  });

  const add = (...actions: Omit<ActionInput, 'name'>[]) =>
    rig.addMqtt({
      serverId: BROKER,
      actions: actions.map((action) => ({ name: action.key, ...action })),
    });
  const execute = (
    deviceId: string,
    action: string,
    given: Record<string, DeviceValue> = {},
    origin: 'flow' | 'test' = 'flow',
  ): Promise<DeviceActionResult> =>
    rig.mqtt.execute({
      deviceId,
      part: 'main',
      action,
      arguments: given,
      origin,
      executionId: '00000000-0000-4000-8000-000000000001',
      correlationId: null,
      flow: null,
    });

  const mqtt = (more: object = {}, action: object = {}) => ({
    key: 'go',
    request: { topic: 'cmnd/power', payload: 'ON', ...more },
    ...action,
  });
  const args = (...keys: string[]) => ({ arguments: keys.map((key) => ({ key, name: key, type: 'text' as const })) });

  it('publishes with QoS and retain, and is sent once the broker took it', async () => {
    const id = await add(
      mqtt(
        { topic: '{{args.topic}}', payload: '{{args.text}}', qos: 1, retain: true },
        { timeoutSeconds: 7, ...args('topic', 'text') },
      ),
    );
    await expect(execute(id, 'go', { topic: 'a/b', text: '{{args.topic}} & <b>' })).resolves.toEqual({
      outcome: 'sent',
    });
    expect(rig.broker.published).toEqual([
      {
        serverId: BROKER,
        topic: 'a/b',
        payload: '{{args.topic}} & <b>',
        options: { qos: 1, retain: true },
        completion: { awaitAcknowledgement: true, acknowledgementTimeoutSeconds: 7 },
      },
    ]);
  });

  it('leaves QoS and retain to the server when they are not set, and can go on without an acknowledgement', async () => {
    await execute(await add(mqtt({}, { waitForAnswer: false, timeoutSeconds: null })), 'go');
    expect(rig.broker.published[0]).toMatchObject({
      options: { qos: undefined, retain: undefined },
      completion: { awaitAcknowledgement: false, acknowledgementTimeoutSeconds: undefined },
    });
  });

  it.each([
    ['Timeout connecting to MQTT server', 'Error', 'unreachable', 'broker_disconnected'],
    ['late', 'MqttAcknowledgementTimeoutError', 'unconfirmed', 'timeout'],
    ['Connection closed', 'Error', 'unconfirmed', 'connection_lost'],
  ])('knows what a failure means: %s', async (message, name, outcome, reason) => {
    rig.broker.onPublish = () => Promise.reject(Object.assign(new Error(message), { name }));
    await expect(execute(await add(mqtt()), 'go')).resolves.toEqual({ outcome, reason });
  });

  it('refuses topics nobody can send to', async () => {
    const id = await add(mqtt({ topic: '{{args.topic}}', reply: { topic: '{{args.reply}}' } }, args('topic', 'reply')));
    const refused = { outcome: 'refused', reason: 'topic_invalid' };
    await expect(execute(id, 'go', { topic: 'a/#', reply: 'b' })).resolves.toEqual(refused);
    await expect(execute(id, 'go', { reply: 'b' })).resolves.toEqual(refused);
    await expect(execute(id, 'go', { topic: 'a', reply: 'b#' })).resolves.toEqual(refused);
    expect(rig.broker.published).toEqual([]);
    // Without a reply topic there is nothing to wait for.
    await expect(execute(id, 'go', { topic: 'a', reply: ' ' })).resolves.toEqual({ outcome: 'sent' });
  });

  describe('with a reply', () => {
    const asking = (timeoutSeconds = 10) => mqtt({ reply: { topic: 'stat/+', timeoutSeconds } });

    it('catches a reply that arrives before the publish has completed', async () => {
      rig.broker.onPublish = async () => {
        rig.broker.send(BROKER, 'stat/power', { POWER: 'ON' });
        await Promise.resolve();
      };
      await expect(execute(await add(asking()), 'go')).resolves.toEqual({
        outcome: 'confirmed',
        data: { topic: 'stat/power', payload: { POWER: 'ON' } },
      });
      expect(rig.broker.filters(BROKER)).toEqual([]);
    });

    it('ignores kept messages, other topics and servers, and what came before the command', async () => {
      rig.broker.send(BROKER, 'stat/old', 'kept', true);
      rig.broker.onPublish = async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        rig.broker.send(BROKER, 'other/power', 'other');
        const elsewhere = new MqttMessageEvent(BROKER + 1, 'stat/new', 'elsewhere', Buffer.from('elsewhere'), false);
        rig.broker.events.emit(MqttMessageEvent.EVENT_NAME, elsewhere);
        rig.broker.send(BROKER, 'stat/new', 'reply');
      };
      const subscribe = rig.broker.client.subscribe;
      rig.broker.client.subscribe = async (...request) => {
        await subscribe(...request);
        rig.broker.send(BROKER, 'stat/early', 'early');
      };
      await expect(execute(await add(asking()), 'go')).resolves.toMatchObject({
        data: { topic: 'stat/new', payload: 'reply' },
      });
    });

    it('gives requests at the same time on one reply topic each their own reply', async () => {
      rig.broker.onPublish = ({ payload }) =>
        void setTimeout(() => rig.broker.send(BROKER, 'stat/result', `re: ${payload}`), 5);
      const id = await add(mqtt({ payload: '{{args.text}}', reply: { topic: 'stat/result' } }, args('text')));
      const results = await Promise.all(['a', 'b', 'c'].map((text) => execute(id, 'go', { text })));
      expect(results.map(({ data }) => (data as { payload: unknown }).payload)).toEqual(['re: a', 're: b', 're: c']);
    });

    it('lets the next request go ahead after one that got no reply', async () => {
      const id = await add(asking(1));
      const [first, second] = [execute(id, 'go'), execute(id, 'go')];
      await expect(first).resolves.toEqual({ outcome: 'unconfirmed', reason: 'no_reply' });
      await eventually(() => expect(rig.broker.published).toHaveLength(2));
      rig.broker.send(BROKER, 'stat/power', 'ON');
      await expect(second).resolves.toMatchObject({ outcome: 'confirmed' });
      expect(rig.broker.filters(BROKER)).toEqual([]);
    });

    it('sends nothing when the reply could not be heard, and waits for none when nothing was sent', async () => {
      const id = await add(asking());
      rig.broker.disconnect(BROKER);
      const unreachable = { outcome: 'unreachable', reason: 'broker_disconnected' };
      await expect(execute(id, 'go')).resolves.toEqual(unreachable);
      rig.broker.reconnect(BROKER);
      rig.broker.onPublish = () => Promise.reject(new Error('no'));
      await expect(execute(id, 'go')).resolves.toEqual(unreachable);
    });
  });
});

import type { CustomDeviceDefinitionInput } from '@attraccess/application-models';
import type { DeviceActionResult, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { MqttMessageEvent } from '../../../mqtt/mqtt-message.event';
import { eventually } from '../../testing/device-flow-rig.test-fixture';
import { BROKER, CustomDeviceRig, FakeHttpDevice } from '../testing/custom-device-rig.test-fixture';

type ActionInput = NonNullable<CustomDeviceDefinitionInput['actions']>[number];

describe('the actions of an HTTP or MQTT device', () => {
  let rig: CustomDeviceRig;
  let web: FakeHttpDevice;

  beforeEach(async () => {
    rig = new CustomDeviceRig();
    web = await new FakeHttpDevice().start();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    rig.stop();
    await web.stop();
  });

  /** An HTTP device when the actions are HTTP ones, an MQTT device otherwise. */
  const add = (...actions: Omit<ActionInput, 'name'>[]) =>
    rig.add({
      connections:
        actions[0].request.kind === 'http'
          ? [{ id: 'web', kind: 'http', baseUrl: web.url, login: { type: 'bearer', token: 'top-secret' } }]
          : [{ id: 'broker', kind: 'mqtt', serverId: BROKER }],
      actions: actions.map((action) => ({ name: action.key, ...action })),
    });
  const execute = (
    deviceId: string,
    action: string,
    given: Record<string, DeviceValue> = {},
    origin: 'flow' | 'test' = 'flow',
  ): Promise<DeviceActionResult> =>
    rig.providerFor(deviceId).then((provider) =>
      provider.execute({
        deviceId,
        part: 'main',
        action,
        arguments: given,
        origin,
        executionId: '00000000-0000-4000-8000-000000000001',
        correlationId: null,
        flow: null,
      }),
    );

  describe('over HTTP', () => {
    const http = (more: object = {}, action: object = {}) => ({
      key: 'go',
      request: { kind: 'http' as const, connectionId: 'web', method: 'POST', path: '/go', ...more },
      ...action,
    });

    it('is confirmed by a 2xx answer, with its body as data', async () => {
      web.answer = (_request, response) => response.writeHead(201).end('{"relay":"on"}');
      await expect(execute(await add(http()), 'go')).resolves.toEqual({
        outcome: 'confirmed',
        data: { relay: 'on' },
      });
      expect(web.requests[0]).toMatchObject({ method: 'POST', url: '/go', body: '' });
      expect(web.requests[0].headers.authorization).toBe('Bearer top-secret');
    });

    it('is rejected by any other answer, and unreachable without one', async () => {
      const id = await add(http());
      web.answer = (_request, response) => response.writeHead(409).end('busy');
      await expect(execute(id, 'go')).resolves.toEqual({ outcome: 'rejected', reason: 'HTTP 409' });
      await web.stop();
      await expect(execute(id, 'go')).resolves.toEqual({ outcome: 'unreachable', reason: 'connection_refused' });
    });

    it('is unconfirmed when no answer came in time, and is not sent again', async () => {
      web.answer = () => undefined;
      const id = await add(http({}, { timeoutSeconds: 1 }));
      await expect(execute(id, 'go')).resolves.toEqual({ outcome: 'unconfirmed', reason: 'timeout' });
      expect(web.requests).toHaveLength(1);
    });

    it('sends no login to an address of its own', async () => {
      await execute(
        await add(
          http(
            { connectionId: null, path: `${web.url}/{{args.path}}` },
            { arguments: [{ key: 'path', name: 'Path', type: 'text' }] },
          ),
        ),
        'go',
        { path: 'a b' },
      );
      expect(web.requests[0]).toMatchObject({ url: '/a%20b' });
      expect(web.requests[0].headers.authorization).toBeUndefined();
    });

    it('goes on after it was sent without waiting, and only logs a later failure, without secrets', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      let finish: () => void = () => undefined;
      web.answer = (_request, response) => void (finish = () => response.writeHead(500).end());
      const id = await add(http({ path: '/go?key=hidden' }, { waitForAnswer: false }));
      await expect(execute(id, 'go')).resolves.toEqual({ outcome: 'sent' });
      await eventually(() => expect(web.requests).toHaveLength(1));
      expect(warn).not.toHaveBeenCalled();
      finish();
      await eventually(() => expect(warn).toHaveBeenCalledTimes(1));
      expect(warn.mock.calls[0][0]).toBe('The action "go" was sent and failed: HTTP 500');
    });

    it('gives a request nobody waits for 30 seconds when nothing else is said', async () => {
      const timeout = jest.spyOn(AbortSignal, 'timeout');
      const id = await add(
        http({}, { key: 'default', waitForAnswer: false, timeoutSeconds: null }),
        http({}, { key: 'own', waitForAnswer: false, timeoutSeconds: 7 }),
      );
      await execute(id, 'default');
      await execute(id, 'own');
      expect(timeout.mock.calls).toEqual([[30_000], [7_000]]);
    });

    it('sets no limit at all when there is none and somebody waits', async () => {
      const timeout = jest.spyOn(AbortSignal, 'timeout');
      await expect(execute(await add(http({}, { timeoutSeconds: null })), 'go')).resolves.toMatchObject({
        outcome: 'confirmed',
      });
      expect(timeout).not.toHaveBeenCalled();
    });

    it('lets no argument of a test send a stored secret to another server', async () => {
      const id = await add(
        http(
          {
            connectionId: null,
            path: '{{args.url}}',
            headers: [{ name: 'X-Key', value: 'hidden', secret: true }],
          },
          { arguments: [{ key: 'url', name: 'URL', type: 'text' }] },
        ),
      );
      await expect(execute(id, 'go', { url: web.url }, 'test')).resolves.toEqual({
        outcome: 'refused',
        reason: 'secret_address_open',
      });
      expect(web.requests).toEqual([]);
      await expect(execute(id, 'go', { url: web.url })).resolves.toMatchObject({ outcome: 'confirmed' });
      expect(web.requests[0].headers['x-key']).toBe('hidden');
    });
  });

  describe('over MQTT', () => {
    const mqtt = (more: object = {}, action: object = {}) => ({
      key: 'go',
      request: { kind: 'mqtt' as const, connectionId: 'broker', topic: 'cmnd/power', payload: 'ON', ...more },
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
      const id = await add(
        mqtt({ topic: '{{args.topic}}', reply: { topic: '{{args.reply}}' } }, args('topic', 'reply')),
      );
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

  it('reads an HTTP state now, with the reason when there is no value', async () => {
    const source = { kind: 'http' as const, connectionId: 'web', path: '/status' };
    const id = await rig.add({
      connections: [{ id: 'web', kind: 'http', baseUrl: web.url }],
      states: [{ key: 'power', name: 'Power', type: 'number', unit: 'W', path: 'power', source }],
    });
    const read = (state = 'power', timeoutMs = 1_000) =>
      rig.http.read({ deviceId: id, part: 'main', state, timeoutMs });
    web.answer = (_request, response) => response.end('{"power":7}');
    await expect(read()).resolves.toMatchObject({ available: true, value: 7, unit: 'W', freshness: 'fresh' });
    web.answer = (_request, response) => response.end('{"power":"off"}');
    await expect(read()).resolves.toMatchObject({ available: false, value: null, reason: 'value_invalid' });
    web.answer = () => undefined;
    await expect(read('power', 30)).resolves.toMatchObject({ available: false, reason: 'timeout' });
    await expect(read('gone')).resolves.toMatchObject({ available: false, reason: 'not_reported' });
  });
});

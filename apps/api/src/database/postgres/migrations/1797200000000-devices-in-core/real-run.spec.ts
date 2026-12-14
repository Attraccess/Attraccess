// Flows of the earlier version, converted and then really run. What they are expected to do was recorded from the
// engine of the earlier version with the same flows, broker and devices.
import { CompanionEventType } from '../../../../companion/companion.types';
import { edges, flow, node } from './flow-builder.test-fixture';
import type { Data, Flow, FlowNode } from './flows';
import { BROKER, eventually, quiet, Workshop } from './workshop.test-fixture';

const started = node('start', 'input.resource.usage.started');
const stopped = node('stop', 'input.resource.usage.stopped');
const message = (topic: string): FlowNode => node('start', 'input.mqtt.message.received', { serverId: BROKER, topic });
const send = (id: string, data: Data): FlowNode =>
  node(id, 'output.mqtt.sendMessage', { serverId: BROKER, failureBehavior: 'fail-flow', ...data });
const http = (id: string, data: Data): FlowNode =>
  node(id, 'output.http.sendRequest', { method: 'GET', failureBehavior: 'fail-flow', ...data });
const iff = (id: string, path: string, comparisonOperator: string, comparisonValue: string): FlowNode =>
  node(id, 'processing.if', { path, comparisonOperator, comparisonValue, comparisonValueIsPath: false });
const say = (id: string, values: Data): FlowNode =>
  node(id, 'processing.variables.set', {
    variables: Object.entries(values).map(([key, value]) => ({ scope: 'flow', key, value })),
  });

const session = { id: 12, user: { id: 7, username: 'ada' } };

describe('converted flows do what they did before', () => {
  let shop: Workshop;

  beforeEach(async () => {
    shop = await Workshop.open();
  });
  afterEach(() => shop.close());

  const install = (...flows: Flow[]) => shop.install(flows);

  it('switch the power on and off by MQTT', async () => {
    await install(
      flow(
        [
          started,
          stopped,
          send('on', { topic: 'cmnd/{{resource.name}}/Power', payload: 'ON', qos: 1 }),
          send('off', { topic: 'cmnd/{{resource.name}}/Power', payload: 'OFF', retain: true }),
        ],
        {
          edges: edges('start>on', 'stop>off'),
        },
      ),
    );
    await shop.start('start', session);
    await shop.start('stop', session);
    expect(shop.published).toEqual([
      { serverId: BROKER, topic: 'cmnd/Resource 1/Power', payload: 'ON', qos: 1, retain: false },
      { serverId: BROKER, topic: 'cmnd/Resource 1/Power', payload: 'OFF', qos: 0, retain: true },
    ]);
  });

  it('start at a sensor with a wildcard topic and decide by its value', async () => {
    await install(
      flow(
        [
          message('workshop/+/temp'),
          iff('hot', 'payload.t', '>', '40'),
          send('fan', { topic: 'fan/set', payload: '{"from":"{{topic}}","t":{{payload.t}},"server":{{serverId}} }' }),
          say('cold', { cold: '{{payload.t}}' }),
        ],
        { edges: edges('start>hot', 'hot:output-true>fan', 'hot:output-false>cold') },
      ),
    );
    shop.broker.send(BROKER, 'workshop/laser/temp', { t: 55 });
    shop.broker.send(BROKER, 'workshop/saw/temp', { t: 20 });
    await eventually(() => {
      expect(shop.said).toEqual({ cold: 20 });
      expect(shop.published).toHaveLength(1);
    });
    expect(shop.published[0]).toMatchObject({
      topic: 'fan/set',
      payload: `{"from":"workshop/laser/temp","t":55,"server":${BROKER} }`,
    });
  });

  it('ask a Tasmota plug and go on with its answer', async () => {
    shop.broker.onPublish = ({ serverId }) => {
      setTimeout(() => shop.broker.send(serverId, 'stat/plug/RESULT', { POWER: 'ON' }), 5);
    };
    await install(
      flow(
        [
          started,
          send('ask', {
            topic: 'cmnd/plug/Power',
            payload: '',
            responseTopic: 'stat/plug/RESULT',
            responseTimeoutSeconds: 2,
          }),
          iff('is', 'response.payload.POWER', '=', 'ON'),
          say('yes', { power: '{{response.payload.POWER}} at {{response.topic}} for {{user.username}}' }),
        ],
        { edges: edges('start>ask', 'ask>is', 'is:output-true>yes') },
      ),
    );
    await shop.start('start', session);
    expect(shop.said).toEqual({ power: 'ON at stat/plug/RESULT for ada' });
  });

  it('wait for a message and go on with it', async () => {
    await install(
      flow([
        started,
        node('wait', 'processing.mqtt.waitForMessage', { serverId: BROKER, topic: 'door/+', timeoutSeconds: 5 }),
        say('end', { door: '{{payload}} at {{topic}}, {{user.username}}' }),
      ]),
    );
    const run = shop.start('start', session);
    await quiet();
    shop.broker.send(BROKER, 'door/1', 'closed');
    await run;
    // The message takes the place of the data, as always.
    expect(shop.said).toEqual({ door: 'closed at door/1, ' });
  });

  it.each([
    ['fail-flow', {}, true],
    ['failure-output', { failure: 'timed out for ada' }, false],
    ['log-and-continue', { end: 'after' }, false],
  ])('treat a timeout with %s as before', async (failureBehavior, said, fails) => {
    await install(
      flow(
        [
          started,
          node('wait', 'processing.mqtt.waitForMessage', {
            serverId: BROKER,
            topic: 'door/+',
            timeoutSeconds: 1,
            failureBehavior,
          }),
          say('end', { end: 'after' }),
          say('failed', { failure: 'timed out for {{user.username}}' }),
        ],
        { edges: edges('start>wait', 'wait>end', 'wait:failure>failed') },
      ),
    );
    const error = await shop.start('start', session).catch((reason: unknown) => reason);
    expect(error !== undefined).toBe(fails);
    expect(shop.said).toEqual(said);
  });

  it('send HTTP requests with templates in every place, and use the JSON answer', async () => {
    shop.http.answer = (_request, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ job: { id: 4 }, list: [1, 2], user: { username: 'device' } }));
    };
    const host = shop.http.url.replace('http://', '');
    await install(
      flow([
        started,
        http('call', {
          url: `http://me:p%40ss@${host}/api/{{user.id}}?name={{user.username}}`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Token': 'geheim', 'X-User': '{{user.username}}' },
          body: '{"user":"{{{user.username}}}","id":{{id}} }',
        }),
        say('end', { job: '{{job.id}}', first: '{{list.[0]}}', who: '{{user.username}}' }),
      ]),
    );
    await shop.start('start', session);
    const [{ method, url, headers, body }] = shop.http.requests;
    expect({ method, url, body }).toEqual({
      method: 'POST',
      url: '/api/7?name=ada',
      body: '{"user":"ada","id":12 }',
    });
    expect(headers).toMatchObject({
      'content-type': 'application/json',
      'x-token': 'geheim',
      'x-user': 'ada',
      authorization: `Basic ${Buffer.from('me:p@ss').toString('base64')}`,
    });
    expect(shop.said).toEqual({ job: 4, first: 1, who: 'device' });
  });

  it('take the host of an address from the flow', async () => {
    const [, host, port] = /http:\/\/(.*):(\d+)/.exec(shop.http.url) as RegExpExecArray;
    await install(
      flow([
        started,
        node('set', 'processing.set-payload', { entries: [{ key: 'port', value: port }] }),
        http('call', { url: `http://${host}:{{port}}/ping`, method: 'GET' }),
      ]),
    );
    await shop.start('start', session);
    expect(shop.http.requests.map(({ method, url }) => ({ method, url }))).toEqual([{ method: 'GET', url: '/ping' }]);
  });

  it.each([
    ['text', 'all good', { answer: 'all good' }, '{{this}}'],
    ['a list', '["a","b"]', { answer: 'b' }, '{{this.[1]}}'],
  ])('go on with %s as the answer', async (_kind, body, said, template) => {
    shop.http.answer = (_request, response) => {
      response.setHeader('Content-Type', body.startsWith('[') ? 'application/json' : 'text/plain');
      response.end(body);
    };
    await install(flow([started, http('call', { url: `${shop.http.url}/x` }), say('end', { answer: template })]));
    await shop.start('start', session);
    expect(shop.said).toEqual(said);
  });

  it.each([
    ['fail-flow', {}, true],
    ['failure-output', { failure: 'ada' }, false],
    // The one thing that differs: the name meant the answer, which there is none of. Before, it fell back to the session.
    ['log-and-continue', { end: '' }, false],
  ])('treat an HTTP error with %s as before', async (failureBehavior, said, fails) => {
    shop.http.answer = (_request, response) => {
      response.statusCode = 500;
      response.end('{"message":"broken"}');
    };
    await install(
      flow(
        [
          started,
          http('call', { url: `${shop.http.url}/x`, failureBehavior }),
          say('end', { end: '{{user.username}}' }),
          say('failed', { failure: '{{user.username}}' }),
        ],
        { edges: edges('start>call', 'call>end', 'call:failure>failed') },
      ),
    );
    const error = await shop.start('start', session).catch((reason: unknown) => reason);
    expect(error !== undefined).toBe(fails);
    expect(shop.said).toEqual(said);
  });

  it('do not wait for a slow HTTP device in dispatch mode', async () => {
    let release: () => void = () => undefined;
    shop.http.answer = (_request, response) => void (release = () => response.end('{"late":1}'));
    await install(
      flow([
        started,
        http('call', { url: `${shop.http.url}/slow`, completionBehavior: 'dispatch' }),
        say('end', { end: 'now {{user.username}}' }),
      ]),
    );
    await shop.start('start', session);
    expect(shop.said).toEqual({ end: 'now ada' });
    await eventually(() => expect(shop.http.requests).toHaveLength(1));
    release();
  });

  it('continue in another flow over a link, with the data of this one', async () => {
    await install(
      flow([message('sensor/+'), node('out', 'link.out', { mode: 'fixed', targets: [{ flowId: 2, nodeId: 'in' }] })]),
      flow([node('in', 'link.in', { name: 'Off' }), send('off', { topic: 'off', payload: '{{payload}}' })], {
        id: 2,
        name: 'Second',
      }),
    );
    shop.broker.send(BROKER, 'sensor/1', 'too hot');
    await eventually(() => expect(shop.published).toMatchObject([{ topic: 'off', payload: 'too hot' }]));
  });

  it('lock and unlock a PC, and start at what happens on it', async () => {
    const { told } = await shop.companion.connect(shop.pc);
    await install(
      flow(
        [
          started,
          stopped,
          node('unlock', 'output.companion.unlock-pc', { deviceId: shop.pc }),
          node('lock', 'output.companion.lock-pc', { deviceId: shop.pc }),
          say('end', { who: '{{user.username}}' }),
          node('app', 'input.companion.foreground_app_changed', { deviceId: shop.pc, appName: 'LightBurn' }),
          say('seen', { app: '{{appName}} {{pid}}' }),
        ],
        { edges: edges('start>unlock', 'stop>lock', 'lock>end', 'app>seen') },
      ),
    );
    await shop.start('start', session);
    await shop.start('stop', session);
    shop.companion.app(shop.pc, 'Word');
    shop.companion.app(shop.pc, 'LightBurn');
    await eventually(() => expect(shop.said).toEqual({ who: 'ada', app: 'LightBurn 1' }));
    expect(told).toEqual([CompanionEventType.COMPANION_UNLOCK_PC, CompanionEventType.COMPANION_LOCK_PC]);
  });

  it('start at every event of a PC, narrowed down as before', async () => {
    await shop.companion.connect(shop.pc);
    const on = (id: string, type: string, data: Data = {}) =>
      node(id, `input.companion.${type}`, { deviceId: shop.pc, ...data });
    await install(
      flow(
        [
          on('idle', 'idle'),
          on('active', 'active'),
          on('in', 'usb_device_connected', { vendorId: 1, productId: 2 }),
          on('out', 'usb_device_disconnected'),
          say('a', { idle: '{{idleSeconds}}' }),
          say('b', { active: '{{platform}}' }),
          say('c', { plugged: '{{product}}' }),
          say('d', { pulled: '{{product}}' }),
        ],
        { edges: edges('idle>a', 'active>b', 'in>c', 'out>d') },
      ),
    );
    const { gateway } = shop.companion;
    const usb = (vendorId: number, product: string) => ({ vendorId, productId: 2, product }) as never;
    gateway.handleIdleEvent(shop.pc, { idleSeconds: 300, platform: 'win32' } as never);
    gateway.handleActiveEvent(shop.pc, { idleSeconds: 0, platform: 'win32' } as never);
    gateway.handleUsbConnectedEvent(shop.pc, usb(9, 'Mouse'));
    gateway.handleUsbConnectedEvent(shop.pc, usb(1, 'Dongle'));
    gateway.handleUsbDisconnectedEvent(shop.pc, usb(9, 'Mouse'));
    await eventually(() =>
      expect(shop.said).toEqual({ idle: 300, active: 'win32', plugged: 'Dongle', pulled: 'Mouse' }),
    );
  });

  it('read a meter at the start and at the end of a session', async () => {
    shop.broker.onPublish = ({ serverId }) => {
      setTimeout(() => shop.broker.send(serverId, 'stat/meter', { kwh: 12.5 }), 5);
    };
    const ask = (id: string) =>
      send(id, { topic: 'cmnd/meter', payload: '', responseTopic: 'stat/meter', responseTimeoutSeconds: 2 });
    await install(
      flow(
        [
          node('begin', 'input.resource.metering.start', { meterId: 3 }),
          ask('first'),
          node('ready', 'output.resource.metering.ready', { meterId: 3, baselineValue: '{{response.payload.kwh}}' }),
          node('collect', 'input.resource.metering.collect', { meterId: 3 }),
          ask('last'),
          node('report', 'output.resource.metering.report', {
            meterId: 3,
            mode: 'total',
            value: '{{response.payload.kwh}}',
            source: '{{response.topic}} {{metering.kind}}',
          }),
        ],
        { edges: edges('begin>first', 'first>ready', 'collect>last', 'last>report') },
      ),
    );
    const completed: unknown[] = [];
    const metering = (kind: string) => ({
      metering: { kind, meterId: 3, complete: async (result: unknown) => void completed.push(result) },
    });
    await shop.start('begin', { metering: { kind: 'start' } }, metering('start'));
    await shop.start('collect', { metering: { kind: 'collect' } }, metering('collect'));
    expect(completed).toEqual([
      { kind: 'ready', baseline: { value: '12.5' }, source: undefined },
      expect.objectContaining({ kind: 'reading', value: '12.5', source: 'stat/meter collect' }),
    ]);
  });

  it('run next to a flow that had to stop', async () => {
    await shop.install(
      [
        flow([message('a'), http('all', { url: shop.http.url, body: '{{json this}}' })]),
        flow([{ ...message('a'), id: 'second' }, send('tell', { topic: 'heard', payload: '{{payload}}' })], { id: 2 }),
      ],
      [1],
    );
    shop.broker.send(BROKER, 'a', 'hello');
    await eventually(() => expect(shop.published).toMatchObject([{ topic: 'heard', payload: 'hello' }]));
    expect(shop.http.requests).toEqual([]);
  });

  it('run in a global flow for the resource that started it', async () => {
    await install(
      flow([started, send('tell', { topic: 'log/{{resource.id}}', payload: '{{user.username}}' })], {
        resourceId: null,
        name: 'Everywhere',
      }),
    );
    await shop.start('start', session, { triggeringResourceId: 8 });
    expect(shop.published).toMatchObject([{ topic: 'log/8', payload: 'ada' }]);
  });

  describe('that set the health of a resource from what a device says about itself', () => {
    const set = (id: string, status: string, reason: string) =>
      node(id, 'output.resource.health.set', { status, identifier: 'plug', reason });
    const watch = (topic: string, path: string, word: string) =>
      flow(
        [
          message(topic),
          iff('is', path, '=', word),
          set('up', 'healthy', ''),
          set('down', 'unhealthy', 'No power at the plug'),
        ],
        { edges: edges('start>is', 'is:output-true>up', 'is:output-false>down') },
      );
    const told = () => shop.health.map(({ status, identifier, reason }) => [status, identifier, reason || null]);
    const UP = ['healthy', 'plug', null];
    const DOWN = ['unhealthy', 'plug', 'No power at the plug'];

    const families: [string, Flow, string, unknown, unknown][] = [
      [
        'Zigbee2MQTT',
        watch('zigbee2mqtt/Lamp/availability', 'payload.state', 'online'),
        'zigbee2mqtt/Lamp/availability',
        { state: 'online' },
        { state: 'offline' },
      ],
      [
        'Zigbee2MQTT with plain text',
        watch('zigbee2mqtt/Lamp/availability', 'payload', 'online'),
        'zigbee2mqtt/Lamp/availability',
        'online',
        'offline',
      ],
      ['Tasmota', watch('tele/plug/LWT', 'payload', 'Online'), 'tele/plug/LWT', 'Online', 'Offline'],
      ['Shelly', watch('shellies/plug/online', 'payload', 'true'), 'shellies/plug/online', 'true', 'false'],
    ];

    it.each(families)('follow %s', async (_name, watching, topic, online, offline) => {
      await install(watching);
      expect(shop.health).toEqual([]);
      shop.broker.send(BROKER, topic, online, true);
      await eventually(() => expect(told()).toEqual([UP]));
      shop.broker.send(BROKER, topic, offline, true);
      await eventually(() => expect(told()).toEqual([UP, DOWN]));
      shop.broker.send(BROKER, topic, online, true);
      await eventually(() => expect(told()).toEqual([UP, DOWN, UP]));
    });

    it.each(families)('start with what the broker kept of %s', async (_name, watching, topic, _online, offline) => {
      shop.broker.send(BROKER, topic, offline, true);
      await install(watching);
      await eventually(() => expect(told()).toEqual([DOWN]));
    });

    it('say nothing while the broker is away, and what is kept afterwards', async () => {
      const [, watching, topic, online, offline] = families[0];
      shop.broker.send(BROKER, topic, online, true);
      await install(watching);
      await eventually(() => expect(told()).toEqual([UP]));
      shop.broker.disconnect(BROKER);
      await quiet();
      shop.broker.send(BROKER, topic, offline, true);
      await quiet();
      expect(told()).toEqual([UP]);
      shop.broker.reconnect(BROKER);
      await eventually(() => expect(told()).toEqual([UP, DOWN]));
    });

    it('start late when the broker is away at first', async () => {
      const [, watching, topic, , offline] = families[0];
      shop.broker.disconnect(BROKER);
      shop.broker.send(BROKER, topic, offline, true);
      await install(watching);
      expect(told()).toEqual([]);
      shop.broker.reconnect(BROKER);
      await eventually(() => expect(told()).toEqual([DOWN]));
    });
  });
});

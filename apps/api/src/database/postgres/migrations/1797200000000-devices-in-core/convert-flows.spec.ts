import { convert, convertOne, edges, flow, node, problemsOf } from './flow-builder.test-fixture';
import type { Data, FlowNode } from './flows';
import { redactFlowData } from '../../../../resources/flows/flow-audit';

const http = (id: string, data: Data = {}): FlowNode =>
  node(id, 'output.http.sendRequest', {
    url: 'http://10.0.0.5/notify',
    method: 'POST',
    failureBehavior: 'fail-flow',
    ...data,
  });
const send = (id: string, data: Data = {}): FlowNode =>
  node(id, 'output.mqtt.sendMessage', {
    serverId: 1,
    topic: 'a/b',
    payload: 'ON',
    failureBehavior: 'fail-flow',
    ...data,
  });
const message = (id = 'start', data: Data = {}): FlowNode =>
  node(id, 'input.mqtt.message.received', { serverId: 1, topic: 'a/b', ...data });
const waitFor = (id: string, data: Data = {}): FlowNode =>
  node(id, 'processing.mqtt.waitForMessage', { serverId: 1, topic: 'a/b', timeoutSeconds: 30, ...data });
const say = (id: string, value: string): FlowNode =>
  node(id, 'processing.variables.set', { variables: [{ scope: 'flow', key: 'k', value }] });
const started = node('start', 'input.resource.usage.started');
const saidBy = (data: Data): string => (data.variables as { value: string }[])[0].value;

describe('devices', () => {
  it('are one per resource and one per global flow, with a number for equal names', () => {
    const { devices, flows } = convert([
      flow([started, send('a')], { id: 1, resourceId: 1 }),
      flow([started, send('a')], { id: 2, resourceId: 1 }),
      flow([started, send('a')], { id: 3, resourceId: 3 }),
      flow([started, http('a')], { id: 4, resourceId: null, name: 'Laser' }),
      flow([started, node('lock', 'output.companion.lock-pc', { deviceId: 5 })], { id: 5, resourceId: 2 }),
      flow([started], { id: 6, resourceId: 2 }),
    ]);

    expect(devices.map(({ name }) => name)).toEqual(['Laser', 'Laser 2', 'Laser 3']);
    expect(devices[0].definition.actions).toHaveLength(1);
    expect(flows[0].nodes[1].data.deviceId).toBe(devices[0].id);
    expect(flows[1].nodes[1].data).toEqual(flows[0].nodes[1].data);
    expect(flows[4].nodes[1]).toEqual({
      id: 'lock',
      type: 'output.device.control',
      data: {
        provider: 'companion',
        deviceId: '5',
        parts: ['main'],
        action: 'lock',
        label: 'device',
        failureBehavior: 'log-and-continue',
      },
    });
  });

  it('get readable names, and share what is configured alike', () => {
    const nodes = [
      message('t1', { topic: 'workshop/+/temp' }),
      send('a', { topic: 'workshop/laser/power' }),
      send('b', { topic: 'workshop/laser/power' }),
      send('c', { topic: 'workshop/laser/power', qos: 1 }),
      send('d', { payload: '{{payload.value}}' }),
      http('e', { url: 'http://u:p@10.0.0.5/notify?key=1' }),
      waitFor('f', { topic: 'workshop/+/temp' }),
    ];
    const { devices, definition, data } = convertOne(nodes);

    expect(devices.map(({ name }) => name)).toEqual(['Laser (MQTT)', 'Laser (HTTP)']);
    expect(definition.actions.map(({ name }) => name)).toEqual([
      'Publish ON to workshop/laser/power',
      'Publish ON to workshop/laser/power 2',
      'Publish to a/b',
    ]);
    expect(devices[1].definition.actions.map(({ name }) => name)).toEqual(['POST 10.0.0.5/notify']);
    expect(definition.actions[2]).toMatchObject({
      key: 'Publish_to_a_b',
      arguments: [{ key: 'payload_value', name: 'payload.value', type: 'text', required: true }],
      request: { payload: '{{args.payload_value}}' },
    });
    expect(definition.events).toEqual([
      {
        key: 'Message_on_workshop_temp',
        name: 'Message on workshop/+/temp',
        connectionId: 'mqtt_1',
        topic: 'workshop/+/temp',
        qos: null,
        includeRetained: true,
        match: null,
      },
    ]);
    expect(data('a').action).toBe(data('b').action);
    expect(data('d').arg_payload_value).toBe('{{device.data.payload.value}}');
  });

  it('name the server when one owner uses several, and only then', () => {
    const serverNames = new Map([
      [1, 'Hall A'],
      [2, 'Hall B'],
    ]);
    const { devices, flows } = convert(
      [
        flow([started, http('h'), send('a'), send('b', { serverId: 2 })], { id: 1, resourceId: 1 }),
        flow([started, send('c', { serverId: 2 })], { id: 2, resourceId: 2 }),
      ],
      { serverNames },
    );

    expect(devices.map(({ name }) => name)).toEqual([
      'Laser (HTTP)',
      'Laser (MQTT, Hall A)',
      'Laser (MQTT, Hall B)',
      'Printer',
    ]);
    const deviceOf = (id: string) => flows[0].nodes.find((found) => found.id === id)?.data.deviceId;
    expect(new Set(['h', 'a', 'b'].map(deviceOf)).size).toBe(3);
    expect(flows[1].nodes[1].data.deviceId).toBe(devices[3].id);
  });

  it('get names and keys without a login, while the same is sent', () => {
    const token = '123456:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';
    const { devices } = convertOne([
      started,
      send('a', { topic: 'door/set', payload: '{"password":"hunter2"}' }),
      send('b', { topic: 'door/set', payload: '{"password":"other"}' }),
      send('c', { topic: `${token}/set`, payload: 'unlock' }),
      waitFor('w', { topic: `${token}/state` }),
      http('h', { url: `https://api.telegram.org/bot${token}/sendMessage?chat_id=hunter2` }),
      http('i', { url: `https://${token.slice(7)}.example.com/x`, body: '{{mapValue id "{\\"1\\":\\"hunter2\\"}"}}' }),
    ]);
    const [mqtt, plain] = devices.map(({ definition }) => definition);
    const { events } = mqtt;

    expect(mqtt.actions.map(({ key, name }) => [key, name])).toEqual([
      ['Publish_to_door_set', 'Publish to door/set'],
      ['Publish_to_door_set_2', 'Publish to door/set 2'],
      ['Publish_unlock_to_set', 'Publish unlock to …/set'],
    ]);
    expect(plain.actions.map(({ key, name }) => [key, name])).toEqual([
      ['POST_api_telegram_org_sendMessage', 'POST api.telegram.org/…/sendMessage'],
      ['POST_example_com_x', 'POST ….example.com/x'],
    ]);
    expect(events).toMatchObject([{ key: 'Message_on_state', name: 'Message on …/state' }]);
    expect(mqtt.connections.map(({ id }) => id)).toEqual(['mqtt_1']);
    expect(plain.connections.map(({ id }) => id)).toEqual(['http_api_telegram_org', 'http_example_com']);
    expect(plain.actions[1].arguments).toMatchObject([{ key: 'mapValue_id', name: 'mapValue id …' }]);
    expect(mqtt.actions.map(({ request }) => (request.kind === 'mqtt' ? request.payload : request.path))).toEqual([
      '{"password":"hunter2"}',
      '{"password":"other"}',
      'unlock',
    ]);
    expect(plain.actions.map(({ request }) => (request.kind === 'mqtt' ? request.payload : request.path))).toEqual([
      `/bot${token}/sendMessage?chat_id=hunter2`,
      '/x',
    ]);
  });
});

describe('settings', () => {
  it.each([
    ['nothing', {}, { waitForAnswer: true, timeoutSeconds: null }, { qos: null, retain: null, reply: null }],
    [
      'dispatch',
      { completionBehavior: 'dispatch', qos: 0, retain: false },
      { waitForAnswer: false, timeoutSeconds: null },
      { qos: 0, retain: false },
    ],
    [
      'an acknowledgement time',
      { acknowledgementTimeoutSeconds: 5, qos: 2, retain: true },
      { waitForAnswer: true, timeoutSeconds: 5 },
      { qos: 2, retain: true },
    ],
    ['a reply', { responseTopic: ' r/{{topic}} ' }, {}, { reply: { topic: 'r/{{args.topic}}', timeoutSeconds: 10 } }],
    [
      'a reply time',
      { responseTopic: 'r', responseTimeoutSeconds: 3 },
      {},
      { reply: { topic: 'r', timeoutSeconds: 3 } },
    ],
  ])('of MQTT messages with %s', (_name, settings, action, request) => {
    const { definition } = convertOne([message(), send('a', settings)]);
    expect(definition.actions[0]).toMatchObject({ ...action, request });
  });

  it.each([
    ['nothing', {}, { waitForAnswer: true, timeoutSeconds: null }],
    ['a time', { timeoutSeconds: 12 }, { waitForAnswer: true, timeoutSeconds: 12 }],
    ['dispatch', { completionBehavior: 'dispatch' }, { waitForAnswer: false, timeoutSeconds: 30 }],
    [
      'dispatch without limit',
      { completionBehavior: 'dispatch', timeoutSeconds: 0 },
      { waitForAnswer: false, timeoutSeconds: null },
    ],
  ])('of HTTP requests with %s', (_name, settings, action) => {
    expect(convertOne([started, http('a', settings)]).definition.actions[0]).toMatchObject(action);
  });

  it.each([
    ['fail-flow', 'fail-flow'],
    ['failure-output', 'failure-output'],
    ['log-and-continue', 'log-and-continue'],
    [undefined, 'failure-output'],
  ])('keep the failure behaviour %s', (failureBehavior, expected) => {
    const { data, definition } = convertOne([
      started,
      waitFor('w', { failureBehavior, subscribeQos: 1 }),
      http('h', { failureBehavior }),
    ]);

    expect(data('w')).toEqual({
      provider: 'custom',
      deviceId: expect.any(String),
      part: 'main',
      waitFor: 'event',
      event: 'Message_on_a_b',
      timeout: 30,
      onTimeout: 'failure',
      label: 'device',
      failureBehavior: expected,
    });
    expect(definition.events[0].qos).toBe(1);
    expect(data('h').failureBehavior).toBe(expected);
  });

  it.each([
    ['an address the old check refused', { url: '{{variables.resource.url}}/on' }],
    ['a method the old check refused', { method: 'post' }],
  ])('end the path at a failure with %s, as before', (_name, settings) => {
    const { data } = convertOne([started, http('h', { failureBehavior: 'log-and-continue', ...settings })]);
    expect(data('h').failureBehavior).toBe('failure-output');
  });

  it.each([
    ['idle', {}, {}],
    ['active', {}, {}],
    ['foreground_app_changed', {}, {}],
    ['usb_device_connected', { vendorId: 1, productId: 2 }, { filter_vendorId: 1, filter_productId: 2 }],
    ['usb_device_disconnected', { productId: 2 }, { filter_productId: 2 }],
  ])('of the PC event %s', (event, settings, filters) => {
    const { data } = convertOne([
      node('start', `input.companion.${event}`, { deviceId: 5, ...settings }),
      say('s', '{{idleSeconds}}{{appName}}{{vendorId}}'),
    ]);

    expect(data('start')).toEqual({
      provider: 'companion',
      deviceId: '5',
      part: 'main',
      event,
      ...filters,
      label: 'device',
    });
    expect(saidBy(data('s'))).toBe('{{device.data.idleSeconds}}{{device.data.appName}}{{device.data.vendorId}}');
  });
});

describe('login data', () => {
  const connectionOf = (data: Data) => convertOne([started, http('a', data)]).definition.connections[0];
  const requestOf = (data: Data) => convertOne([started, http('a', data)]).definition.actions[0].request;
  const basic = (text: string) => `Basic ${Buffer.from(text).toString('base64')}`;

  it.each([
    ['a bearer token', { headers: { Authorization: 'Bearer abc' } }, { login: { type: 'bearer', token: 'abc' } }],
    [
      'a basic login',
      { headers: { authorization: basic('me:p:w') } },
      { login: { type: 'basic', username: 'me', password: 'p:w' } },
    ],
    [
      'an address',
      { url: 'http://me:p%40w@h/x' },
      { baseUrl: 'http://h', login: { type: 'basic', username: 'me', password: 'p@w' }, headers: [] },
    ],
    [
      'an address without a password',
      { url: 'http://me@h/x' },
      { baseUrl: 'http://h', headers: [{ name: 'Authorization', value: basic('me:') }] },
    ],
    [
      'another scheme',
      { headers: { Authorization: 'Digest x y' } },
      { login: { type: 'none' }, headers: [{ name: 'Authorization', value: 'Digest x y', secret: true }] },
    ],
    [
      'other headers',
      { headers: { 'X-Api-Key': 'k', Cookie: 'c', Accept: 'a' } },
      {
        headers: [
          { name: 'X-Api-Key', value: 'k', secret: true },
          { name: 'Cookie', value: 'c', secret: true },
        ],
      },
    ],
  ])('of %s moves into the connection', (_name, data, connection) => {
    expect(connectionOf(data)).toMatchObject(connection);
  });

  it('separates connections of different logins and leaves open headers at the request', () => {
    const { definition } = convertOne([
      started,
      http('a', { headers: { 'X-Token': 'one', Accept: 'text/plain' } }),
      http('b', { headers: { 'X-Token': 'two', Accept: 'text/plain' } }),
      http('c', { headers: { 'x-token': 'lost', 'X-Token': 'two' } }),
    ]);
    expect(definition.connections.map(({ id }) => id)).toEqual(['http_10_0_0_5', 'http_10_0_0_5_2']);
    expect(definition.actions[0].request).toMatchObject({
      headers: [{ name: 'Accept', value: 'text/plain', secret: false }],
    });
    expect(definition.actions[2].request.connectionId).toBe('http_10_0_0_5_2');
  });

  it('stays secret at the request when the host depends on the flow', () => {
    expect(requestOf({ url: 'http://me:pw@{{user.username}}.local/x', headers: { 'X-Key': 'k' } })).toEqual({
      kind: 'http',
      connectionId: null,
      method: 'POST',
      path: 'http://{{args.user_username}}.local/x',
      headers: [
        { name: 'Authorization', value: basic('me:pw'), secret: true },
        { name: 'X-Key', value: 'k', secret: true },
      ],
      body: '',
    });
  });

  it('hides fixed text beside an expression unless it only names the kind of login', () => {
    const { headers } = requestOf({ headers: { Authorization: 'Bearer {{id}}', 'X-Key': 'abc{{id}}' } }) as {
      headers: unknown[];
    };
    expect(headers).toEqual([
      { name: 'Authorization', value: 'Bearer {{args.id}}', secret: false },
      { name: 'X-Key', value: 'abc{{args.id}}', secret: true },
    ]);
  });

  it('names the setting of a login inside an expression after the header, which the audit log masks', () => {
    const value = '{{mapValue id "{\\"1\\":\\"Bearer geheim\\"}"}}';
    const { data } = convertOne([started, http('h', { headers: { Authorization: value, 'X-Map': value } })]);
    expect(data('h')).toMatchObject({ arg_Authorization: value });
    expect(JSON.stringify(redactFlowData(data('h')))).not.toContain('geheim');
  });
});

describe('labels', () => {
  it('differ only where two results are needed at once', () => {
    const { data } = convertOne([
      message(),
      send('a'),
      send('b', { responseTopic: 'r' }),
      say('s', '{{topic}} {{response.payload}}'),
    ]);

    expect(saidBy(data('s'))).toBe(`{{${data('start').label}.data.topic}} {{${data('b').label}.data.payload}}`);
    expect(data('start').label).not.toBe(data('b').label);
    expect(data('start').label).not.toBe(data('a').label);
  });

  it('avoid names the flow uses itself', () => {
    const set = node('set', 'processing.set-payload', { entries: [{ key: 'device', value: 'mine' }] });
    const { data } = convertOne([message(), set, say('s', '{{device}} {{topic}}')]);

    expect(saidBy(data('s'))).toBe('{{device}} {{device2.data.topic}}');
  });
});

describe('links', () => {
  const link = (id: string, targets: unknown): FlowNode => node(id, 'link.out', { mode: 'fixed', targets });

  it('carry the data into another flow, fixed or by name', () => {
    const { flows } = convert([
      flow([started, http('h'), link('out', [{ flowId: 2, nodeId: 'in' }])], { id: 1 }),
      flow([node('in', 'link.in', { name: 'Go' }), say('s', '{{state}}')], { id: 2 }),
      flow([message(), node('out', 'link.out', { mode: 'byName', name: ' Go ' })], { id: 3, resourceId: null }),
      flow([node('in', 'link.in', { name: 'Go' }), say('s', '{{topic}}')], { id: 4, resourceId: 2 }),
    ]);
    expect(saidBy(flows[3].nodes[1].data)).toMatch(/^\{\{device2?\.data\.topic\}\}$/);
    // A message without a state and an answer with one meet here: the answer is meant.
    expect(flows[1].problems).toEqual([]);
    expect(saidBy(flows[1].nodes[1].data)).toMatch(/^\{\{device2?\.data\.state\}\}$/);
  });
});

describe('what cannot be converted', () => {
  const merged = { edges: edges('start>h', 'h>s', 'h:failure>s') };

  it.each<[string, FlowNode[], object, object]>([
    [
      'two meanings of a name',
      [started, http('h', { failureBehavior: 'failure-output' }), say('s', 'x {{user.id}}')],
      merged,
      {
        nodeId: 's',
        field: 'variables[0].value',
        expression: 'user.id',
        code: 'ambiguous_name',
        details: { name: 'user', first: '1:h', second: null },
      },
    ],
    [
      'two meanings of a place',
      [
        started,
        http('h', { failureBehavior: 'failure-output' }),
        node('s', 'processing.if', { path: 'id', comparisonOperator: '=', comparisonValue: '1' }),
      ],
      merged,
      { field: 'path', expression: 'id', code: 'ambiguous_name' },
    ],
    [
      'all data',
      [started, send('a'), say('s', '{{json this}}')],
      {},
      { code: 'dynamic_template', expression: 'this', details: { name: 'this' } },
    ],
    [
      'all data from the root',
      [message(), say('s', '{{#each payload}}{{json @root}}{{/each}}')],
      {},
      { code: 'dynamic_template', expression: '@root' },
    ],
    [
      'a name from the data',
      [message(), say('s', '{{lookup this payload.name}}')],
      {},
      { code: 'dynamic_template', expression: 'this' },
    ],
    [
      'a template from the data',
      [message(), say('s', '{{render payload.template}}')],
      {},
      { code: 'dynamic_template', expression: 'render payload.template' },
    ],
    [
      'a missing server',
      [started, send('a', { serverId: 9 })],
      {},
      { nodeId: 'a', field: 'serverId', code: 'missing_mqtt_server', details: { serverId: 9 } },
    ],
    [
      'no server',
      [message('start', { serverId: undefined })],
      {},
      { field: 'serverId', code: 'missing_mqtt_server', details: { serverId: null } },
    ],
    [
      'a missing PC',
      [started, node('a', 'output.companion.unlock-pc', { deviceId: 6 })],
      {},
      { field: 'deviceId', code: 'missing_companion_pc', details: { deviceId: 6 } },
    ],
    [
      'a broken template',
      [started, send('a', { payload: '{{#if x}}' })],
      {},
      { field: 'payload', code: 'broken_template', details: { message: expect.any(String) } },
    ],
    [
      'an unknown template function',
      [started, http('a', { body: '{{shout name}}' })],
      {},
      { field: 'body', code: 'broken_template', details: { message: 'There is no template function "shout"' } },
    ],
    ['no address', [started, http('a', { url: '' })], {}, { field: 'url', code: 'invalid_setting' }],
    [
      'an address without a scheme',
      [started, http('a', { url: 'me:pw@host/x' })],
      {},
      { field: 'url', code: 'invalid_setting' },
    ],
    [
      'a header that is no text',
      [started, http('a', { headers: { 'X-A': 5 } })],
      {},
      { field: 'headers.X-A', code: 'invalid_setting' },
    ],
    ['no topic', [started, send('a', { topic: '' })], {}, { field: 'topic', code: 'invalid_setting' }],
    [
      'no time to wait',
      [started, waitFor('a', { timeoutSeconds: undefined })],
      {},
      { field: 'timeoutSeconds', code: 'invalid_setting' },
    ],
    [
      'an answer that may set the quantity of a billing item',
      [
        started,
        http('h'),
        node('b', 'output.resource.billing.calculation.set-additional-items', { name: 'x', quantity: 1 }),
      ],
      {},
      { nodeId: 'b', field: 'quantity', code: 'answer_may_set_value', details: { name: 'quantity' } },
    ],
    [
      'the server as a value to compare',
      [message(), node('s', 'processing.if', { path: 'serverId', comparisonOperator: '=', comparisonValue: '1' })],
      {},
      { code: 'no_replacement' },
    ],
  ])('%s', (_name, nodes, own, problem) => {
    expect(problemsOf(nodes, own)).toEqual(expect.arrayContaining([expect.objectContaining(problem)]));
  });

  it('never shows login data', () => {
    const problems = problemsOf([
      started,
      http('a', { url: 'http://me:pw@host/{{#if', headers: { 'X-Token': 'geheim{{#if' } }),
    ]);
    expect(JSON.stringify(problems)).not.toMatch(/me:pw|geheim/);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('is fine when nobody reads the name with two meanings', () => {
    expect(
      problemsOf(
        [started, http('h', { failureBehavior: 'failure-output' }), say('s', 'done {{resource.name}}')],
        merged,
      ),
    ).toEqual([]);
  });
});

describe('special readers', () => {
  it('compares with the number of the server', () => {
    const compare = {
      path: 'payload.server',
      comparisonOperator: '=',
      comparisonValue: 'serverId',
      comparisonValueIsPath: true,
    };
    const { data } = convertOne([message(), node('if', 'processing.if', compare)]);
    expect(data('if')).toEqual({
      path: 'device.data.payload.server',
      comparisonOperator: '=',
      comparisonValue: '1',
      comparisonValueIsPath: false,
    });
  });

  it('notes that the health of a resource no longer comes from an answer by itself', () => {
    const { flows } = convert([
      flow([started, http('h'), node('health', 'output.resource.health.set', { status: 'healthy' })]),
    ]);
    expect(flows[0].problems).toEqual([]);
    expect(flows[0].noLongerRead).toEqual([expect.objectContaining({ name: 'health' })]);
  });

  it('writes into moved data where it is read', () => {
    const { data } = convertOne([
      message(),
      node('set', 'processing.set-payload', {
        entries: [
          { key: 'payload.a', value: '1' },
          { key: 'b', value: '2' },
        ],
      }),
      node('get', 'processing.variables.get', {
        variables: [{ scope: 'flow', key: '{{topic}}', payloadPath: '[payload].c' }],
      }),
      say('s', '{{payload.a}} {{b}}'),
    ]);
    expect(data('set').entries).toEqual([
      { key: 'device.data.payload.a', value: '1' },
      { key: 'b', value: '2' },
    ]);
    expect(data('get').variables).toEqual([
      { scope: 'flow', key: '{{device.data.topic}}', payloadPath: 'device.data[payload].c' },
    ]);
    expect(saidBy(data('s'))).toBe('{{device.data.payload.a}} {{b}}');
  });

  it('writes into data an entry before it just made', () => {
    const entries = [
      { key: 'a.b', value: '1' },
      { key: 'a', value: '{{a}}' },
      { key: 'a.b', value: '{{a.b}}' },
    ];
    const { data } = convertOne([
      message(),
      http('h'),
      node('set', 'processing.set-payload', { entries }),
      node('get', 'processing.variables.get', {
        variables: ['c', 'c.d'].map((payloadPath) => ({ scope: 'flow', key: 'k', payloadPath })),
      }),
      say('s', '{{a.b}} {{c.d}}'),
    ]);
    expect(data('set').entries).toEqual([
      { key: 'device.data.a.b', value: '1' },
      { key: 'a', value: '{{device.data.a}}' },
      { key: 'a.b', value: '{{device.data.a.b}}' },
    ]);
    expect(data('get').variables).toMatchObject([{ payloadPath: 'c' }, { payloadPath: 'c.d' }]);
    expect(saidBy(data('s'))).toBe('{{a.b}} {{c.d}}');
  });

  it('writes several entries into a name that is hidden behind a message', () => {
    const entries = ['order.state', 'order.user'].map((key) => ({ key, value: '1' }));
    const { data } = convertOne([
      node('start', 'input.button'),
      node('first', 'processing.set-payload', { entries: [{ key: 'order.id', value: '1' }] }),
      waitFor('w'),
      node('set', 'processing.set-payload', { entries }),
    ]);
    expect(data('set').entries).toEqual(entries);
  });

  it('leaves flows without converted nodes as they are, even broken ones', () => {
    const nodes = [started, say('s', '{{#if x}}'), say('t', '{{json this}}')];
    expect(convert([flow(nodes)]).flows[0]).toMatchObject({ nodes, problems: [], converted: false });
  });
});

describe('plugin nodes', () => {
  it('are removed, and what follows them no longer runs', () => {
    const nodes = [started, node('p', 'plugin.someone.thing'), say('s', '{{x}}')];
    const { flows } = convert([flow(nodes)]);
    expect(flows[0].nodes).toEqual([nodes[0], nodes[2]]);
    expect(flows[0].removed).toEqual([nodes[1]]);
  });
});

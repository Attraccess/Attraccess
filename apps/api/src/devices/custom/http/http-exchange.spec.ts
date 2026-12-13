import type { CustomDeviceDefinition, CustomDeviceHttpRequest } from '@attraccess/application-models';
import { FakeHttpDevice } from '../testing/custom-device-rig.test-fixture';
import { httpCall } from './http-call';
import { exchange, fetchText, type ExchangeOptions } from './http-exchange';

const opened = (value: string) => {
  if (value === 'broken') throw new Error('cannot decrypt "broken"');
  return value.replace('sealed:', '');
};

describe('a request of a self-defined device', () => {
  let device: FakeHttpDevice;
  let other: FakeHttpDevice;

  beforeEach(async () => {
    device = await new FakeHttpDevice().start();
    other = await new FakeHttpDevice().start();
  });

  afterEach(async () => {
    await device.stop();
    await other.stop();
  });

  const request = (more: Partial<CustomDeviceHttpRequest>): CustomDeviceHttpRequest => ({
    kind: 'http',
    connectionId: null,
    method: 'GET',
    path: '',
    headers: [],
    body: '',
    ...more,
  });
  const connection = (more: object = {}): Pick<CustomDeviceDefinition, 'connections'> => ({
    connections: [{ id: 'web', kind: 'http', baseUrl: device.url, login: { type: 'none' }, headers: [], ...more }],
  });
  const options: ExchangeOptions = { maxBytes: 1_000, timeoutMs: 2_000 };

  it('puts arguments in exactly as they are, once', async () => {
    const call = httpCall(
      connection(),
      request({
        connectionId: 'web',
        method: '{{args.method}}',
        path: '/set?text={{ args.text }}',
        headers: [{ name: 'X-Text', value: '{{args.text}}', secret: false }],
        body: '{"a":"{{args.text}}","b":"{{args.empty}}"}',
      }),
      opened,
      { method: 'post', text: '<b>&{{args.method}}' },
    );
    await exchange(call, options);
    expect(call.body).toBe('{"a":"<b>&{{args.method}}","b":""}');
    expect(device.requests[0]).toMatchObject({
      method: 'POST',
      headers: { 'x-text': '<b>&{{args.method}}' },
      body: '{"a":"<b>&{{args.method}}","b":""}',
    });
  });

  it.each([
    [{ type: 'basic', username: 'me', password: 'sealed:pass' }, `Basic ${Buffer.from('me:pass').toString('base64')}`],
    [{ type: 'bearer', token: 'sealed:abc' }, 'Bearer abc'],
  ])('sends the login of its connection', async (login, authorization) => {
    const headers = [{ name: 'X-Key', value: 'sealed:key', secret: true }];
    await exchange(httpCall(connection({ login, headers }), request({ connectionId: 'web' }), opened), options);
    expect(device.requests[0].headers).toMatchObject({ authorization, 'x-key': 'key' });
  });

  it('lets a header of the request replace one of the connection', () => {
    const call = httpCall(
      connection({ login: { type: 'bearer', token: 'abc' } }),
      request({ connectionId: 'web', headers: [{ name: 'authorization', value: 'Own', secret: false }] }),
      opened,
    );
    expect(call.headers).toEqual({ authorization: 'Own' });
  });

  it('sends no login to a server it is redirected to', async () => {
    device.answer = (_request, response) => response.writeHead(307, { location: `${other.url}/next` }).end();
    other.answer = (_request, response) => response.end('"there"');
    const definition = connection({
      login: { type: 'bearer', token: 'abc' },
      headers: [
        { name: 'X-Own', value: 'hidden', secret: true },
        { name: 'X-Api-Key', value: 'not marked as secret', secret: false },
        { name: 'X-Plain', value: 'plain', secret: false },
      ],
    });
    const outcome = await exchange(httpCall(definition, request({ connectionId: 'web' }), opened), options);
    expect(outcome).toEqual({ kind: 'answer', status: 200, data: 'there' });
    const [{ headers }] = other.requests;
    expect(headers).toMatchObject({ 'x-plain': 'plain' });
    expect(Object.keys(headers)).not.toEqual(expect.arrayContaining(['authorization']));
    expect(headers['x-own']).toBeUndefined();
    expect(headers['x-api-key']).toBeUndefined();
  });

  it.each([
    [request({ connectionId: 'gone' }), {}, 'address_invalid'],
    [request({ path: 'ftp://host/' }), {}, 'address_invalid'],
    [request({ path: 'no address' }), {}, 'address_invalid'],
    [request({ connectionId: 'web', method: 'GET /x' }), {}, 'request_invalid'],
    [request({ connectionId: 'web', headers: [{ name: 'X', value: 'a\nb', secret: false }] }), {}, 'request_invalid'],
    [request({ connectionId: 'web', headers: [{ name: 'X', value: null, secret: true }] }), {}, 'secret_missing'],
    [
      request({ connectionId: 'web', headers: [{ name: 'X', value: 'broken', secret: true }] }),
      {},
      'secret_unreadable',
    ],
    [
      request({ path: '{{args.url}}', headers: [{ name: 'X', value: 'sealed:x', secret: true }] }),
      { url: 'http://host' },
      'secret_address_open',
    ],
  ])('refuses what cannot be sent: %j', (wrong, given, reason) => {
    expect(() => httpCall(connection(), wrong, opened, given, true)).toThrow(reason);
  });

  it('answers JSON parsed and everything else as text', async () => {
    const answers = ['{"a":1}', '[1,2]', 'plain', ''];
    device.answer = (_request, response) => response.end(answers[device.requests.length - 1]);
    const call = httpCall(connection(), request({ connectionId: 'web' }), opened);
    const data = [];
    while (data.length < answers.length) data.push(((await exchange(call, options)) as { data: unknown }).data);
    expect(data).toEqual([{ a: 1 }, [1, 2], 'plain', '']);
  });

  it('gives up on an answer that is too large, too slow or breaks off', async () => {
    const call = httpCall(connection(), request({ connectionId: 'web' }), opened);
    device.answer = (_request, response) => response.end('x'.repeat(2_000));
    await expect(exchange(call, options)).resolves.toEqual({ kind: 'unknown', reason: 'answer_too_large' });
    device.answer = () => undefined;
    await expect(exchange(call, { ...options, timeoutMs: 30 })).resolves.toEqual({
      kind: 'unknown',
      reason: 'timeout',
    });
    // Bytes that trickle in do not make it wait longer.
    device.answer = (_request, response) => {
      const timer = setInterval(() => response.write('x'), 5);
      response.on('close', () => clearInterval(timer));
    };
    await expect(exchange(call, { ...options, timeoutMs: 60 })).resolves.toEqual({
      kind: 'unknown',
      reason: 'timeout',
    });
    device.answer = (_request, response) => response.destroy();
    await expect(exchange(call, options)).resolves.toEqual({ kind: 'unknown', reason: 'connection_lost' });
    device.answer = ({ url }, response) => response.writeHead(302, { location: `${url}a` }).end();
    await expect(exchange(call, options)).resolves.toEqual({ kind: 'unknown', reason: 'too_many_redirects' });
  });

  it('knows when nothing was sent', async () => {
    await device.stop();
    const call = httpCall(connection(), request({ connectionId: 'web' }), opened);
    await expect(exchange(call, options)).resolves.toEqual({ kind: 'unreachable', reason: 'connection_refused' });
    const missing = { ...call, url: 'http://does-not-exist.invalid/' };
    await expect(exchange(missing, options)).resolves.toEqual({ kind: 'unreachable', reason: 'host_not_found' });
  });

  it('keeps the text of an answer that says it failed', async () => {
    device.answer = (_request, response) => response.writeHead(404).end('{"error":"none"}');
    const call = httpCall(connection(), request({ connectionId: 'web' }), opened);
    await expect(fetchText(call, 1_000)).resolves.toEqual({
      reason: 'HTTP 404',
      text: '{"error":"none"}',
      status: 404,
    });
  });
});

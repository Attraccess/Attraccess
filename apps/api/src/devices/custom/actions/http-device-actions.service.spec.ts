import type { HttpDeviceDefinitionInput } from '@attraccess/application-models';
import type { DeviceActionResult, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { eventually } from '../../testing/device-flow-rig.test-fixture';
import { CustomDeviceRig, FakeHttpDevice } from '../testing/custom-device-rig.test-fixture';

type ActionInput = NonNullable<HttpDeviceDefinitionInput['actions']>[number];

describe('the actions of an HTTP device', () => {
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

  const add = (...actions: Omit<ActionInput, 'name'>[]) =>
    rig.addHttp({
      connections: [{ id: 'web', baseUrl: web.url, login: { type: 'bearer', token: 'top-secret' } }],
      actions: actions.map((action) => ({ name: action.key, ...action })),
    });
  const execute = (
    deviceId: string,
    action: string,
    given: Record<string, DeviceValue> = {},
    origin: 'flow' | 'test' = 'flow',
  ): Promise<DeviceActionResult> =>
    rig.http.execute({
      deviceId,
      part: 'main',
      action,
      arguments: given,
      origin,
      executionId: '00000000-0000-4000-8000-000000000001',
      correlationId: null,
      flow: null,
    });

  const http = (more: object = {}, action: object = {}) => ({
    key: 'go',
    request: { connectionId: 'web', method: 'POST', path: '/go', ...more },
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

  it('reads an HTTP state now, with the reason when there is no value', async () => {
    const source = { connectionId: 'web', path: '/status' };
    const id = await rig.addHttp({
      connections: [{ id: 'web', baseUrl: web.url }],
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

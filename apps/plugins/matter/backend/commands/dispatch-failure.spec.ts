// The split between "provably not sent" and "unknown", against the errors the real sidecar client raises.
import { randomUUID } from 'node:crypto';
import { SidecarHttpClient } from '../client/rest-client';
import { FakeSidecar, HOST_VERSION, TOKEN, entry } from '../testing/fake-sidecar.test-utils';
import { classifyDispatchFailure } from './dispatch-failure';

const requestId = randomUUID();

const envelope = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ error: { code, message: 'no', correlationId: randomUUID(), retryable: false, ...extra } });

describe('classifyDispatchFailure with the sidecar client', () => {
  let fake: FakeSidecar;
  let client: SidecarHttpClient;
  beforeEach(async () => {
    fake = await FakeSidecar.start();
    client = new SidecarHttpClient(
      { url: fake.url, token: TOKEN },
      { attraccessVersion: HOST_VERSION, pluginVersion: entry.plugin, sidecarVersion: entry.sidecar },
    );
  });
  afterEach(async () => {
    client.close();
    await fake.stop();
  });

  const invoke = () =>
    client.call('commands.invoke', {
      params: { nodeId: '5' },
      body: { requestId, endpointId: 1, clusterId: 6, commandId: 1, payload: {} },
      timeoutMs: 50,
    });

  const failureOf = async () => classifyDispatchFailure(await invoke().catch((error: unknown) => error));

  const answer = (status: number, body: string) => {
    fake.restOverride = (_request, response) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(body);
    };
  };

  it('says not sent when nothing listens', async () => {
    await fake.stop();
    expect(await failureOf()).toEqual({ result: 'not_sent' });
  });

  it('is uncertain when the connection drops after the request arrived', async () => {
    fake.restOverride = (request) => void request.socket.destroy();
    expect(await failureOf()).toEqual({ result: 'uncertain', reason: 'sidecar_lost_before_acceptance' });
    expect(fake.requests).toHaveLength(1);
  });

  it('is uncertain with a timeout when no answer comes, and sends once', async () => {
    fake.restOverride = () => undefined;
    expect(await failureOf()).toEqual({ result: 'uncertain', reason: 'timeout' });
    expect(fake.requests).toHaveLength(1);
  });

  it.each([
    ['the sidecar deadline', 504, envelope(504, 'timeout', { outcome: 'uncertain' }), 'timeout'],
    ['an internal error', 500, envelope(500, 'internal_error'), 'sidecar_lost_before_acceptance'],
    ['a draining sidecar', 503, envelope(503, 'sidecar_unavailable'), 'sidecar_lost_before_acceptance'],
    ['a proxy error', 502, '<html>bad gateway</html>', 'sidecar_lost_before_acceptance'],
    ['an answer outside the contract', 200, '{"done":true}', 'sidecar_lost_before_acceptance'],
  ])('is uncertain after %s', async (_case, status, body, reason) => {
    answer(status, body);
    expect(await failureOf()).toEqual({ result: 'uncertain', reason });
  });

  it.each([
    [501, 'unsupported_capability'],
    [400, 'validation_failed'],
    [401, 'unauthorized'],
    [409, 'incompatible_release'],
  ])('says not sent for a %i %s refusal', async (status, code) => {
    answer(status, envelope(status, code));
    expect(await failureOf()).toEqual({ result: 'not_sent' });
  });

  it('is uncertain for anything it does not know', () => {
    expect(classifyDispatchFailure(new Error('bug'))).toMatchObject({ result: 'uncertain' });
  });
});

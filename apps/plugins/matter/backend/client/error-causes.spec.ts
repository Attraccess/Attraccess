// The structured cause and technical detail the status page translates, and that nothing secret gets into them.
import { UNAUTHORIZED_MESSAGE } from '@attraccess/matter-contract';
import { selfSignedCertificate } from '../testing/certs';
import { FakeSidecar, HOST_VERSION, TOKEN, entry } from '../testing/fake-sidecar.test-utils';
import { SidecarConnection } from './connection';
import {
  classifyHttpFailure,
  classifyNetworkError,
  closedUnexpectedly,
  fromErrorEnvelope,
  protocolError,
  streamSilent,
} from './errors';
import { SidecarHttpClient } from './rest-client';
import { parseEndpoint } from './url';

const failing = (code: string) => Object.assign(new Error('boom'), { code });
const caught = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('the cause of a connection failure', () => {
  it.each([
    [classifyNetworkError(failing('ECONNREFUSED')), 'unreachable', 'ECONNREFUSED'],
    [classifyNetworkError(new Error('closed')), 'unreachable', null],
    [classifyNetworkError(failing('CERT_HAS_EXPIRED')), 'tls', 'CERT_HAS_EXPIRED'],
    [closedUnexpectedly(1006), 'stream_cut_off', 'WebSocket 1006'],
    [closedUnexpectedly(1011), 'stream_closed', 'WebSocket 1011'],
    [streamSilent(), 'stream_silent', null],
    [protocolError(), 'stream_contract', null],
    [classifyHttpFailure(401, 'proxy'), 'http_unauthorized', 'HTTP 401'],
    [classifyHttpFailure(403, 'proxy'), 'http_forbidden', 'HTTP 403'],
    [classifyHttpFailure(400, 'proxy'), 'http_not_sidecar', 'HTTP 400'],
    [classifyHttpFailure(404, 'proxy'), 'http_not_sidecar', 'HTTP 404'],
    [classifyHttpFailure(502, 'proxy'), 'http_status', 'HTTP 502'],
    [classifyHttpFailure(504, 'proxy', null, 'uncertain'), 'http_status', 'HTTP 504'],
    [caught(() => parseEndpoint('nonsense')), 'url_invalid', null],
    [caught(() => parseEndpoint('ftp://host')), 'url_protocol', null],
    [
      fromErrorEnvelope({ code: 'busy', message: 'Busy now.', correlationId: 'c', retryable: true }),
      'sidecar',
      'Busy now.',
    ],
  ])('%s is %s', (error, errorCause, technicalDetail) => {
    expect(error).toMatchObject({ errorCause, technicalDetail });
  });
});

describe('the last error of the connection', () => {
  let fake: FakeSidecar | undefined;
  let connection: SidecarConnection;

  const create = (hostVersion: string | undefined = HOST_VERSION) =>
    (connection = new SidecarConnection({
      hostVersion,
      pluginVersion: entry.plugin,
      logger: { debug: () => undefined, warn: () => undefined },
      random: () => 0,
    }));
  const degraded = async () => {
    const deadline = Date.now() + 4_000;
    while (connection.status().state !== 'degraded') {
      if (Date.now() > deadline) throw new Error('timed out');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return connection.status().lastError;
  };

  afterEach(async () => {
    jest.restoreAllMocks();
    connection?.stop();
    await fake?.stop();
    fake = undefined;
  });

  it('names an unreachable sidecar with its network code', async () => {
    create().configure({ url: 'http://127.0.0.1:1', token: TOKEN });
    expect(await degraded()).toMatchObject({ cause: 'unreachable', detail: 'ECONNREFUSED', code: 'network' });
  });

  it.each([
    ['not JSON', 'nonsense', 'response_not_json'],
    ['outside the contract', '{}', 'response_contract'],
    ['too large', 'x'.repeat(3_000_000), 'response_too_large'],
  ])('names an answer that is %s', async (_name, body, cause) => {
    fake = await FakeSidecar.start();
    fake.restOverride = (_req, res) => void res.writeHead(200).end(body);
    create().configure({ url: fake.url, token: TOKEN });
    expect(await degraded()).toMatchObject({ cause, detail: null });
  });

  it('names a missing host version, an unsupported combination and a bug', async () => {
    create('').configure({ url: 'http://127.0.0.1:1', token: TOKEN });
    expect(await degraded()).toMatchObject({ cause: 'host_version_unavailable' });
    connection.stop();

    fake = await FakeSidecar.start();
    fake.sidecarVersion = '99.0.0';
    create().configure({ url: fake.url, token: TOKEN });
    expect(await degraded()).toMatchObject({ cause: 'unsupported_combination' });
    connection.stop();

    jest.spyOn(SidecarHttpClient.prototype, 'version').mockRejectedValueOnce(new TypeError(`boom ${TOKEN}`));
    create().configure({ url: fake.url, token: TOKEN });
    expect(await degraded()).toMatchObject({ cause: 'unexpected', detail: null });
  });

  it('keeps the cause given for unusable settings', () => {
    create().misconfigure('wrong', 'deployment_settings', 'MATTER_SIDECAR_URL: must be a URL.');
    expect(connection.status().lastError).toMatchObject({
      cause: 'deployment_settings',
      detail: 'MATTER_SIDECAR_URL: must be a URL.',
    });
  });

  it('passes the 401 hint through as the detail, without token, header value or setup code', async () => {
    fake = await FakeSidecar.start({ tokens: ['another-token-0123456789abcdef0123456789'] });
    fake.unauthorizedMessage = UNAUTHORIZED_MESSAGE;
    create().configure({ url: fake.url, token: TOKEN });
    expect(await degraded()).toMatchObject({ cause: 'sidecar', detail: UNAUTHORIZED_MESSAGE });
    connection.stop();

    fake.unauthorizedMessage = `rejected ${TOKEN}, Bearer abc.def and MT:Y.K90AFN00KA0648G00 or 34970112332`;
    create().configure({ url: fake.url, token: TOKEN });
    const error = await degraded();
    expect(error?.detail).toBe('rejected [redacted], Bearer [redacted] and [redacted] or [redacted]');
    for (const secret of [TOKEN, 'abc.def', 'MT:', '34970112332']) expect(JSON.stringify(error)).not.toContain(secret);
  });

  it('scrubs the detail of unusable settings too', () => {
    create().misconfigure('wrong', 'deployment_settings', 'Bearer abc.def 34970112332');
    expect(connection.status().lastError?.detail).toBe('Bearer [redacted] [redacted]');
  });

  it('keeps the cause of a certificate that does not verify', async () => {
    fake = await FakeSidecar.start({ tls: await selfSignedCertificate() });
    create().configure({ url: fake.url, token: TOKEN });
    expect(await degraded()).toMatchObject({ cause: 'tls' });
  });
});

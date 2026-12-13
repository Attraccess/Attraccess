import { createHash } from 'node:crypto';
import { ShellyHttpClient, ShellyNetworkError, ShellyUnauthorizedError } from './http-client';
import { ShellyProbeService } from '../devices/discovery/probe.service';

describe('Shelly HTTP authentication', () => {
  let fetchMock: jest.SpyInstance;
  const client = new ShellyHttpClient();
  const url = 'http://192.0.2.1/rpc/Switch.Set?id=0';
  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => jest.restoreAllMocks());
  it('sends no credentials until challenged and preserves the JSON body on retry', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="device"' } }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(
      client.postJson(url, { on: true }, { currentPassword: 'secret', username: ' operator ' }),
    ).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
    expect(fetchMock.mock.calls[1]).toEqual([
      url,
      expect.objectContaining({
        method: 'POST',
        body: '{"on":true}',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Basic ${Buffer.from('operator:secret').toString('base64')}`,
        },
      }),
    ]);
  });
  it.each(['SHA-256', ' SHA-256 '])(
    'answers a %s digest challenge for the exact requested method and URI',
    async (algorithm) => {
      fetchMock
        .mockResolvedValueOnce(
          new Response('', {
            status: 401,
            headers: {
              'WWW-Authenticate': `Digest realm="shelly", nonce="server-nonce", qop="auth,auth-int", algorithm=${algorithm}, opaque="opaque-value"`,
            },
          }),
        )
        .mockResolvedValueOnce(Response.json({ id: 0 }));
      await client.getJson(url, { currentPassword: 'secret' });
      const authorization = fetchMock.mock.calls[1][1].headers.Authorization as string;
      const cnonce = /cnonce="([a-f0-9]+)"/.exec(authorization)?.[1];
      expect(cnonce).toMatch(/^[a-f0-9]{16}$/);
      const hash = (value: string) =>
        createHash(algorithm.trim().toLowerCase().replace('-', '')).update(value).digest('hex');
      const expected = hash(
        `${hash('admin:shelly:secret')}:server-nonce:00000001:${cnonce}:auth:${hash('GET:/rpc/Switch.Set?id=0')}`,
      );
      expect(authorization).toContain(`response="${expected}"`);
      expect(authorization).toContain('opaque="opaque-value"');
      expect(authorization).toContain('qop=auth, nc=00000001');
    },
  );
  it('supports SHA-256 digest without qop', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response('', {
          status: 401,
          headers: {
            'WWW-Authenticate': 'Digest realm="shelly", nonce="nonce", algorithm=SHA-256',
          },
        }),
      )
      .mockResolvedValueOnce(Response.json({}));
    await client.getJson(url, { currentPassword: 'secret' });
    expect(fetchMock.mock.calls[1][1].headers.Authorization).not.toContain('qop=');
  });
  it.each([
    'Digest realm="shelly", nonce="nonce", algorithm=MD5',
    'Digest realm="shelly", nonce="nonce"',
    'Digest realm="shelly", algorithm=SHA-256',
    'Bearer token',
  ])('rejects unsupported/incomplete challenges without sending credentials: %s', async (challenge) => {
    fetchMock.mockResolvedValue(new Response('', { status: 401, headers: { 'WWW-Authenticate': challenge } }));
    await expect(client.getJson(url, { currentPassword: 'secret' })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('never sends the password of a Gen2+ device in a Basic header, whatever answers on its address', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="impostor"' } }),
    );
    await expect(client.getJson(url, { generation: 2, currentPassword: 'secret' })).rejects.toThrow(
      'Unexpected Shelly authentication challenge',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('answers a Gen1 device only in Basic and a Gen2+ device in Digest', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Digest realm="r", nonce="n", algorithm=SHA-256' },
      }),
    );
    await expect(client.getJson(url, { generation: 1, currentPassword: 'secret' })).rejects.toThrow(
      'Unexpected Shelly authentication challenge',
    );
    fetchMock
      .mockResolvedValueOnce(
        new Response('', {
          status: 401,
          headers: { 'WWW-Authenticate': 'Digest realm="r", nonce="n", algorithm=SHA-256' },
        }),
      )
      .mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(client.getJson(url, { generation: 2, currentPassword: 'secret' })).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toMatch(/^Digest /);
  });

  it('does not retry unauthenticated failures without a password', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    const failure = client.getJson(url, {});
    await expect(failure).rejects.toThrow('HTTP 401');
    await expect(failure).rejects.toMatchObject({ credentialsSent: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('tells a rejected password apart from other failures', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="x"' } }))
      .mockResolvedValueOnce(new Response('', { status: 401 }));
    const failure = client.getJson(url, { currentPassword: 'wrong' });
    await expect(failure).rejects.toBeInstanceOf(ShellyUnauthorizedError);
    await expect(failure).rejects.toMatchObject({ credentialsSent: true });
  });
  it('keeps the query string, which can carry a new password, out of error messages', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 500 }));
    const failure = client.getJson('http://192.0.2.1/settings/login?password=new-secret', {});
    await expect(failure).rejects.toThrow('Shelly request http://192.0.2.1/settings/login failed: HTTP 500');
    await expect(failure).rejects.not.toThrow('new-secret');
  });
  it('reports whether the device asked for and accepted the credentials', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ open: true }));
    await expect(client.getJsonWithAuthInfo(url, { currentPassword: 'pw' })).resolves.toEqual({
      json: { open: true },
      authenticated: false,
    });
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="x"' } }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(client.getJsonWithAuthInfo(url, { currentPassword: 'pw' })).resolves.toEqual({
      json: { ok: true },
      authenticated: true,
    });
  });
});

describe('Shelly network failures', () => {
  const client = new ShellyHttpClient();
  afterEach(() => jest.restoreAllMocks());

  it('names the device and the cause instead of a bare "fetch failed", without the query string', async () => {
    const failure = new TypeError('fetch failed', {
      cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
    });
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(failure);

    const request = client.getJson('http://192.0.2.1/settings/mqtt?mqtt_pass=secret', { currentPassword: null });

    await expect(request).rejects.toThrow(
      'Shelly request http://192.0.2.1/settings/mqtt failed: the device could not be reached (ECONNRESET)',
    );
    await expect(request).rejects.not.toThrow(/secret/);
  });

  it('reports a timeout as no answer in time', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));

    const error = await client.getJson('http://192.0.2.1/shelly', { currentPassword: null }).catch((e) => e);
    expect(error).toBeInstanceOf(ShellyNetworkError);
    expect(error).toMatchObject({
      message: 'Shelly request http://192.0.2.1/shelly failed: the device did not answer in time',
      timedOut: true,
    });
  });

  it('tells a refused connection apart from a timeout', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const error = await client.getJson('http://192.0.2.1/shelly', { currentPassword: null }).catch((e) => e);
    expect(error).toMatchObject({ name: 'ShellyNetworkError', timedOut: false });
  });

  it('reports a timeout while the body arrives as the same timeout', async () => {
    const body = jest.fn().mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError'));
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, json: body } as unknown as Response);
    const error = await client.getJson('http://192.0.2.1/shelly', { currentPassword: null }).catch((e) => e);
    expect(error).toBeInstanceOf(ShellyNetworkError);
    expect(error).toMatchObject({ timedOut: true, message: expect.stringContaining('did not answer in time') });
  });

  it('lets a malformed body fail as it is', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    } as unknown as Response);
    await expect(client.getJson('http://192.0.2.1/shelly', { currentPassword: null })).rejects.toThrow(SyntaxError);
  });

  it('waits as long as the caller asks', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, json: async () => ({}) } as Response);
    await client.getJson('http://192.0.2.1/shelly', { currentPassword: null }, { timeoutMs: 3000 });
    await client.getJson('http://192.0.2.1/shelly', { currentPassword: null });
    expect(timeout.mock.calls).toEqual([[3000], [8000]]);
  });
});

describe('Shelly generation probing', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each([
    [
      { type: 'SHSW-25', auth: true },
      { generation: 1, model: 'SHSW-25', authState: 'required' },
    ],
    [{ auth: false }, { generation: 1, model: null, authState: 'none' }],
    [
      { gen: 2, model: 'SNSW', auth_en: true },
      { generation: 2, model: 'SNSW', authState: 'required' },
    ],
    [
      { gen: 3, auth_en: false },
      { generation: 3, model: null, authState: 'none' },
    ],
  ])('interprets %p', async (raw, expected) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(raw));
    await expect(new ShellyProbeService().probe('192.0.2.1')).resolves.toEqual({ hardwareId: null, ...expected, raw });
  });

  it('names the device by its MAC address, however it is written', async () => {
    for (const mac of ['a8032abe5434', 'A8:03:2A:BE:54:34']) {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ gen: 2, mac }));
      await expect(new ShellyProbeService().probe('192.0.2.1')).resolves.toMatchObject({ hardwareId: 'A8032ABE5434' });
    }
  });
});

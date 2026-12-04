import { ShellyDeviceApiService } from './device-api.service';
import { ShellyHttpClient, ShellyUnauthorizedError } from './http-client';

describe('ShellyDeviceApiService', () => {
  const fetchMock = jest.fn();
  let service: ShellyDeviceApiService;

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as typeof fetch;
    service = new ShellyDeviceApiService(new ShellyHttpClient());
  });

  it('reads status and config from Gen1 devices', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ relay: [{ ison: true }] }))
      .mockResolvedValueOnce(jsonResponse({ name: 'Workshop relay' }));

    const result = await service.getDeviceInfo({ ipAddress: '192.168.1.10', generation: 1 });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://192.168.1.10/status',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://192.168.1.10/settings',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(result).toMatchObject({
      generation: 1,
      status: { relay: [{ ison: true }] },
      config: { name: 'Workshop relay' },
      authChallenged: false,
    });
  });

  it('reads status and config from Gen2+ devices', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ 'switch:0': { output: true } }))
      .mockResolvedValueOnce(jsonResponse({ sys: { device: { name: 'Workshop relay' } } }));

    const result = await service.getDeviceInfo({ ipAddress: '192.168.1.11', generation: 2 });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://192.168.1.11/rpc/Shelly.GetStatus',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://192.168.1.11/rpc/Shelly.GetConfig',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(result).toMatchObject({
      generation: 2,
      status: { 'switch:0': { output: true } },
      config: { sys: { device: { name: 'Workshop relay' } } },
      authChallenged: false,
    });
  });

  it('reports when the protected config read was challenged and accepted', async () => {
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      const authorized = 'Authorization' in ((init.headers as Record<string, string>) ?? {});
      if (!authorized) return challenge(DIGEST);
      return jsonResponse(url.endsWith('GetConfig') ? { sys: {} } : { ok: true });
    });

    const result = await service.getDeviceInfo({ ipAddress: '192.168.1.12', generation: 2, currentPassword: 'pw' });

    expect(result).toMatchObject({ config: { sys: {} }, authChallenged: true });
  });

  it('sets Gen1 admin auth through settings login', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ enabled: true }));

    await service.setAdminPassword({
      ipAddress: '192.168.1.12',
      generation: 1,
      username: 'admin',
      password: 'new secret',
    });

    const requestedUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestedUrl.href).toBe('http://192.168.1.12/settings/login?enabled=1&username=admin&password=new+secret');
  });

  it('sets Gen2+ admin auth through Shelly.SetAuth', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ id: 'shellyplus1pm-aabbcc' }))
      .mockResolvedValueOnce(jsonResponse({ restart_required: true }));

    await service.setAdminPassword({
      ipAddress: '192.168.1.13',
      generation: 2,
      username: 'admin',
      password: 'new secret',
    });

    expect(fetchMock).toHaveBeenNthCalledWith(1, 'http://192.168.1.13/shelly', expect.any(Object));
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://192.168.1.13/rpc/Shelly.SetAuth',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          user: 'admin',
          realm: 'shellyplus1pm-aabbcc',
          ha1: '959bd1eedea16f1fe2cf785b32db9bf357d50b2954e36e45f1e7965c98ba1f61',
        }),
      }),
    );
  });

  it.each([
    [1, 'http://192.168.1.14/settings'],
    [2, 'http://192.168.1.14/rpc/Shelly.GetConfig'],
  ])('verifies a Gen%s admin password with a protected read', async (generation, url) => {
    fetchMock
      .mockResolvedValueOnce(challenge(generation === 1 ? 'Basic realm="shelly"' : DIGEST))
      .mockResolvedValueOnce(jsonResponse({}));

    await expect(
      service.verifyAdminPassword({ ipAddress: '192.168.1.14', generation, currentPassword: 'pw' }),
    ).resolves.toBe('verified');
    expect(fetchMock.mock.calls.map(([called]) => called)).toEqual([url, url]);
  });

  it('reports a device that answers the protected read without a challenge as not requiring a password', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await expect(
      service.verifyAdminPassword({ ipAddress: '192.168.1.15', generation: 2, currentPassword: 'pw' }),
    ).resolves.toBe('not-required');
  });

  it('rejects a wrong password', async () => {
    fetchMock.mockResolvedValueOnce(challenge(DIGEST)).mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(
      service.verifyAdminPassword({ ipAddress: '192.168.1.16', generation: 2, currentPassword: 'wrong' }),
    ).rejects.toBeInstanceOf(ShellyUnauthorizedError);
  });
});

const DIGEST = 'Digest realm="shelly", nonce="n", algorithm=SHA-256';

function challenge(header: string): Response {
  return new Response('', { status: 401, headers: { 'WWW-Authenticate': header } });
}

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

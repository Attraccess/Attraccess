import { LicenseServerClient, LicenseServerHttpError } from './license-server.client';

const credentials = { instanceId: 'inst', instanceSecret: 'secret-secret-secret' };

function sse(chunks: string[]) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

describe('LicenseServerClient', () => {
  const client = new LicenseServerClient();
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => jest.restoreAllMocks());

  it('registers without credentials and validates the answer', async () => {
    fetchMock.mockResolvedValue(Response.json({ instanceId: 'a', instanceSecret: 'b'.repeat(32) }));
    await expect(client.register('https://ls.test', { url: null, version: '2', protocolVersion: 1 })).resolves.toEqual({
      instanceId: 'a',
      instanceSecret: 'b'.repeat(32),
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ls.test/api/v1/instances/register');
    expect(init.headers.authorization).toBeUndefined();
  });

  it('sends the instance secret as a bearer token and refuses a malformed answer', async () => {
    fetchMock.mockResolvedValue(Response.json({ changed: true }));
    await expect(
      client.sync('https://ls.test', credentials, { url: null, version: '2', knownKeyListVersion: 0 }),
    ).rejects.toThrow('does not understand');
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe('Bearer secret-secret-secret');
  });

  it('names why the server could not be reached, instead of "fetch failed"', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }));
    await expect(client.register('https://ls.test', { url: null, version: '2', protocolVersion: 1 })).rejects.toThrow(
      'Could not reach the license server (ECONNREFUSED)',
    );
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    await expect(
      client.sync('https://ls.test', credentials, { url: null, version: '2', knownKeyListVersion: 0 }),
    ).rejects.toThrow(/did not answer within 15 seconds/);
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const controller = new AbortController();
    await expect(
      client.listen('https://ls.test', credentials, { onOpen: jest.fn(), onKeysChanged: jest.fn() }, controller.signal),
    ).rejects.toThrow('Could not reach the license server');
    controller.abort();
    fetchMock.mockRejectedValue(new DOMException('aborted', 'AbortError'));
    await expect(
      client.listen('https://ls.test', credentials, { onOpen: jest.fn(), onKeysChanged: jest.fn() }, controller.signal),
    ).rejects.toThrow('aborted');
  });

  it('throws the status of an error answer', async () => {
    fetchMock.mockResolvedValue(new Response('no', { status: 401 }));
    await expect(client.telemetry('https://ls.test', credentials, {} as never)).rejects.toEqual(
      expect.objectContaining({ status: 401, name: 'LicenseServerHttpError' }),
    );
    expect(new LicenseServerHttpError(500, 'x').status).toBe(500);
  });

  it('reads keys-changed events from a stream, ignoring heartbeats, also split across chunks', async () => {
    fetchMock.mockResolvedValue(
      sse([
        ': heartbeat\n\n',
        'event: keys-',
        'changed\ndata: {}\n\n',
        ': hb\n\nevent: other\n\n',
        'event: keys-changed\n\n',
      ]),
    );
    const onOpen = jest.fn();
    const onKeysChanged = jest.fn();
    await client.listen('https://ls.test', credentials, { onOpen, onKeysChanged }, new AbortController().signal);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onKeysChanged).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ accept: 'text/event-stream' });
  });

  it('fails the stream with the status when the server refuses it', async () => {
    fetchMock.mockResolvedValue(new Response('no', { status: 401 }));
    await expect(
      client.listen(
        'https://ls.test',
        credentials,
        { onOpen: jest.fn(), onKeysChanged: jest.fn() },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ status: 401 });
  });
});

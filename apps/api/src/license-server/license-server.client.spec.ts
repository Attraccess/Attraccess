import {
  EventStreamParser,
  LICENSE_SERVER_MAX_ANSWER_BYTES,
  LicenseServerClient,
  LicenseServerHttpError,
} from './license-server.client';

const credentials = { instanceId: 'inst', instanceSecret: 'secret-secret-secret' };

function sse(chunks: string[], contentType = 'text/event-stream; charset=utf-8') {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': contentType } },
  );
}

const listenTo = (client: LicenseServerClient, handlers = { onOpen: jest.fn(), onKeysChanged: jest.fn() }) =>
  client.listen('https://ls.test', credentials, handlers, new AbortController().signal);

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
    ).rejects.toMatchObject({ code: 'bad-answer', message: expect.stringContaining('does not understand') });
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
    ).rejects.toMatchObject({ code: 'timeout', message: expect.stringMatching(/did not answer within 15 seconds/) });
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

  it('accepts fields a newer server adds to its answers', async () => {
    fetchMock.mockResolvedValue(Response.json({ instanceId: 'a', instanceSecret: 'b'.repeat(32), hint: 'new' }));
    await expect(client.register('https://ls.test', { url: null, version: '2', protocolVersion: 1 })).resolves.toEqual({
      instanceId: 'a',
      instanceSecret: 'b'.repeat(32),
    });
  });

  it('refuses an answer larger than 1 MiB, declared or not, without parsing it', async () => {
    const big = JSON.stringify({ changed: true, keyList: 'x'.repeat(LICENSE_SERVER_MAX_ANSWER_BYTES) });
    fetchMock.mockResolvedValue(new Response(big, { headers: { 'content-length': String(big.length) } }));
    const sync = () => client.sync('https://ls.test', credentials, { url: null, version: '2', knownKeyListVersion: 0 });
    await expect(sync()).rejects.toMatchObject({ code: 'bad-answer', message: expect.stringContaining('too large') });
    const chunked = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 20; i++) controller.enqueue(new Uint8Array(64 * 1024).fill(32));
        controller.close();
      },
    });
    fetchMock.mockResolvedValue(new Response(chunked));
    await expect(sync()).rejects.toMatchObject({ code: 'bad-answer', message: expect.stringContaining('too large') });
  });

  it('marks a refused request with its error code', async () => {
    fetchMock.mockResolvedValue(new Response('no', { status: 503 }));
    await expect(
      client.register('https://ls.test', { url: null, version: '2', protocolVersion: 1 }),
    ).rejects.toMatchObject({ code: 'http-error', status: 503 });
    fetchMock.mockResolvedValue(new Response('no', { status: 401 }));
    await expect(
      client.register('https://ls.test', { url: null, version: '2', protocolVersion: 1 }),
    ).rejects.toMatchObject({ code: 'unauthorized', status: 401 });
  });

  it('opens no stream for an answer that is not an event stream (a proxy page, a captive portal)', async () => {
    const onOpen = jest.fn();
    fetchMock.mockResolvedValue(sse(['event: keys-changed\n\n'], 'text/html'));
    await expect(listenTo(client, { onOpen, onKeysChanged: jest.fn() })).rejects.toMatchObject({ code: 'bad-answer' });
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await expect(listenTo(client, { onOpen, onKeysChanged: jest.fn() })).rejects.toMatchObject({ code: 'bad-answer' });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('fails a stream whose line grows past 64 KiB, so it reconnects instead of filling memory', async () => {
    const onKeysChanged = jest.fn();
    fetchMock.mockResolvedValue(sse(['event: keys-changed\n\n', ...Array(70).fill('x'.repeat(1024))]));
    await expect(listenTo(client, { onOpen: jest.fn(), onKeysChanged })).rejects.toMatchObject({ code: 'bad-answer' });
    expect(onKeysChanged).toHaveBeenCalledTimes(1);
  });
});

describe('EventStreamParser', () => {
  it('reads CRLF and LF lines, events split anywhere, and ignores comments and data', () => {
    const events: string[] = [];
    const parser = new EventStreamParser((name) => events.push(name));
    for (const chunk of ['event: a\r', '\n', 'data: {"x":1}\r\n\r\n: hb\n\nev', 'ent:b\n', '\nevent: c\n']) {
      parser.push(chunk);
    }
    expect(events).toEqual(['a', 'b']);
    parser.push('\n');
    expect(events).toEqual(['a', 'b', 'c']);
  });

  it('keeps long streams of short events cheap: only the unfinished line is kept', () => {
    const parser = new EventStreamParser(() => undefined);
    for (let i = 0; i < 10_000; i++) parser.push(': heartbeat\n\n');
    expect((parser as unknown as { line: string }).line).toBe('');
  });
});

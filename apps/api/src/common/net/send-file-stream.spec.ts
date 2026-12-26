import { createReadStream, mkdtempSync, rmSync, writeFileSync, type ReadStream } from 'fs';
import express, { type Response } from 'express';
import { get, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';
import { once } from 'events';
import { tmpdir } from 'os';
import { join } from 'path';
import { sendFileStream } from './send-file-stream';

const SIZE = 8 * 1024 * 1024;
const FILE = Buffer.alloc(SIZE, 'attraccess');

describe('sendFileStream', () => {
  const logger = { error: jest.fn() };
  let folder: string;
  let server: Server;
  let stream: ReadStream;
  /** What a request does with the opened file. */
  let handle: (res: Response) => void | Promise<void>;

  const send = (res: Response) =>
    sendFileStream(res, stream, {
      headers: { 'Content-Length': String(SIZE), 'Content-Disposition': 'attachment; filename="a.bin"' },
      errorMessage: 'Could not read the file',
      logger,
    });

  beforeEach(async () => {
    logger.error.mockClear();
    folder = mkdtempSync(join(tmpdir(), 'send-file-'));
    writeFileSync(join(folder, 'a.bin'), FILE);
    stream = createReadStream(join(folder, 'a.bin'));
    handle = send;
    const app = express();
    app.get('/', (_req, res) => void handle(res));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
  });

  afterEach(async () => {
    stream.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(folder, { recursive: true, force: true });
  });

  const request = () => get({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, agent: false });
  const response = async () => (await once(request(), 'response'))[0] as IncomingMessage;
  const closed = async () => {
    if (!stream.closed) await once(stream, 'close');
    return stream.closed;
  };
  async function bodyOf(res: IncomingMessage) {
    const chunks: Buffer[] = [];
    for await (const chunk of res) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  it('sends the whole file with its headers and closes it', async () => {
    const res = await response();

    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({
      'content-length': String(SIZE),
      'content-disposition': 'attachment; filename="a.bin"',
    });
    expect((await bodyOf(res)).equals(FILE)).toBe(true);
    expect(await closed()).toBe(true);
  });

  it('closes the file with the response', async () => {
    const res = await response();
    res.destroy();

    expect(await closed()).toBe(true);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('closes the file of a response that is already closed', async () => {
    const left = new Promise<void>((resolve) => {
      handle = async (res) => {
        client.destroy();
        await once(res, 'close');
        send(res);
        resolve();
      };
    });
    const client = request().on('error', () => undefined);
    await left;

    expect(await closed()).toBe(true);
  });

  it('answers 500 without the headers of the file when reading fails at the start', async () => {
    handle = (res) => {
      send(res);
      stream.destroy(new Error('disk failure'));
    };
    const res = await response();

    expect(res.statusCode).toBe(500);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.headers['content-disposition']).toBeUndefined();
    expect((await bodyOf(res)).toString()).toBe('Could not read the file');
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('disk failure'), expect.anything());
  });

  it('ends the connection when reading fails after the start', async () => {
    const res = await response();
    stream.destroy(new Error('disk failure'));

    await expect(bodyOf(res)).rejects.toThrow('aborted');
    expect(await closed()).toBe(true);
  });

  it('closes the file when a header is not allowed', async () => {
    const failed = new Promise<unknown>((resolve) => {
      handle = (res) => {
        try {
          sendFileStream(res, stream, { headers: { 'X-Name': 'a\nb' }, errorMessage: 'failed', logger });
        } catch (error) {
          resolve(error);
          res.status(404).send();
        }
      };
    });
    await response();

    expect(await failed).toMatchObject({ code: 'ERR_INVALID_CHAR' });
    expect(await closed()).toBe(true);
  });
});

import { createReadStream, mkdtempSync, rmSync, writeFileSync, type ReadStream } from 'fs';
import express, { type Response } from 'express';
import { once } from 'events';
import { get, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { AttractapFirmwareController } from './firmware.controller';

const IMAGE = Buffer.alloc(4 * 1024 * 1024, 7);

describe('AttractapFirmwareController downloads', () => {
  let folder: string;
  let server: Server;
  let streams: ReadStream[];
  let service: { getFirmwareBinarySize: jest.Mock; getFirmwareBinaryStream: jest.Mock; getOtaFile: jest.Mock };

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'firmware-download-'));
    writeFileSync(join(folder, 'image.bin'), IMAGE);
    streams = [];
    const open = () => {
      const stream = createReadStream(join(folder, 'image.bin'));
      streams.push(stream);
      return stream;
    };
    service = {
      getFirmwareBinarySize: jest.fn(() => IMAGE.length),
      getFirmwareBinaryStream: jest.fn(open),
      getOtaFile: jest.fn(() => ({ stream: open(), size: IMAGE.length, filename: 'ota.bin' })),
    };
    const controller = Object.assign(Object.create(AttractapFirmwareController.prototype), {
      attractapFirmwareService: service,
      logger: { debug: jest.fn(), error: jest.fn(), log: jest.fn(), warn: jest.fn() },
    }) as AttractapFirmwareController;
    const app = express();
    app.get('/full', (_req, res: Response) => void controller.getFirmwareBinary('n', 'v', 'f', res));
    app.get('/ota', (_req, res: Response) => void controller.downloadFirmwareBinary('n', 'v', res));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
  });

  afterEach(async () => {
    streams.forEach((stream) => stream.destroy());
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(folder, { recursive: true, force: true });
  });

  async function download(path: string): Promise<IncomingMessage> {
    const { port } = server.address() as AddressInfo;
    return (await once(get({ host: '127.0.0.1', port, path, agent: false }), 'response'))[0];
  }

  it.each([
    ['/full', 'firmware.bin'],
    ['/ota', 'ota.bin'],
  ])('sends the unchanged image for %s', async (path, filename) => {
    const res = await download(path);
    const chunks: Buffer[] = [];
    for await (const chunk of res) chunks.push(chunk as Buffer);

    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${filename}"`,
      'content-length': String(IMAGE.length),
      'cache-control': 'no-cache',
    });
    expect(Buffer.concat(chunks).equals(IMAGE)).toBe(true);
  });

  it.each(['/full', '/ota'])('closes firmware files reliably for %s', async (path) => {
    const res = await download(path);
    res.destroy();

    if (!streams[0].closed) await once(streams[0], 'close');
    expect(streams[0].closed).toBe(true);
  });

  it('answers 404 when the size is not known', async () => {
    service.getFirmwareBinarySize.mockImplementation(() => {
      throw new Error('missing');
    });

    const res = await download('/full');

    expect(res.statusCode).toBe(404);
    expect(streams.filter((stream) => !stream.destroyed)).toEqual([]);
  });
});

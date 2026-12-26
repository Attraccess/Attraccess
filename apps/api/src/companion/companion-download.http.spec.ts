import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createReadStream } from 'fs';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { get, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { CompanionDownloadController } from './companion.controller';
import { CompanionService } from './companion.service';
import { COMPANION_DEVICE_STORE } from './companion-device.port';
import { MetricsService } from '../metrics/metrics.service';
import type { CompanionManifestDto } from './dtos/companion.dto';

const MANIFEST: CompanionManifestDto = {
  version: '1.0.0',
  buildId: 'abc123',
  platforms: [{ platform: 'linux', arch: 'x64', filename: 'companion-linux-x64.AppImage' }],
};

const PAYLOADS = ['<script>alert(1)</script>', '<svg onload=alert(1)>'];

/** The public companion download route answers a wrong link with fixed plain text, never with the link's parts. */
describe('companion download (HTTP)', () => {
  let app: INestApplication;
  let service: CompanionService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [CompanionDownloadController],
      providers: [
        CompanionService,
        { provide: COMPANION_DEVICE_STORE, useValue: {} },
        { provide: MetricsService, useValue: { companionDownloadsTotal: { inc: jest.fn() } } },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
    service = module.get(CompanionService);
  });
  afterEach(async () => app?.close());

  const setManifest = (manifest: CompanionManifestDto | null) => {
    (service as unknown as { manifest: CompanionManifestDto | null }).manifest = manifest;
  };

  describe.each([
    ['without a manifest', null],
    ['with a manifest', MANIFEST],
  ])('%s', (_label, manifest) => {
    beforeEach(() => setManifest(manifest));

    it.each(
      PAYLOADS.flatMap((payload) => [
        [payload, 'x64'],
        ['linux', payload],
      ]),
    )('answers /download/%s/%s with the fixed plain-text 404', async (platform, arch) => {
      const res = await request(app.getHttpServer())
        .get(`/companion/download/${encodeURIComponent(platform)}/${encodeURIComponent(arch)}`)
        .expect(404);

      expect(res.headers['content-type']).toMatch(/^text\/plain\b/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.text).toBe('Companion binary not found');
    });
  });

  it('answers a listed binary that is missing on disk with the same plain-text 404', async () => {
    setManifest(MANIFEST);

    const res = await request(app.getHttpServer()).get('/companion/download/linux/x64').expect(404);

    expect(res.headers['content-type']).toMatch(/^text\/plain\b/);
    expect(res.text).toBe('Companion binary not found');
  });

  describe('a download that does not finish', () => {
    let dir: string;
    let file: string;
    let server: Server;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'companion-download-'));
      file = join(dir, 'binary');
      await writeFile(file, Buffer.alloc(32 * 1024 * 1024));
    });
    afterEach(() => rm(dir, { recursive: true, force: true }));

    const url = () => {
      server = app.getHttpServer();
      if (!server.listening) server.listen(0);
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}/companion/download/linux/x64`;
    };

    const serve = (stream: Readable) =>
      jest.spyOn(service, 'getBinaryStream').mockReturnValue({ stream, size: 32 * 1024 * 1024, filename: 'binary' });

    const closed = (stream: Readable) =>
      new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 2000);
        stream.once('close', () => {
          clearTimeout(timer);
          resolve(true);
        });
      });

    it('closes the file when the client goes away', async () => {
      const stream = createReadStream(file);
      serve(stream);
      const released = closed(stream);

      const req = get(url(), (res) => res.once('data', () => req.destroy()));
      req.on('error', () => undefined);

      expect(await released).toBe(true);
    });

    it('closes the file when the client went away before the download started', async () => {
      // Holds the request back until its connection is gone, as a slow step before the route would.
      await app.close();
      const module = await Test.createTestingModule({
        controllers: [CompanionDownloadController],
        providers: [
          CompanionService,
          { provide: COMPANION_DEVICE_STORE, useValue: {} },
          { provide: MetricsService, useValue: { companionDownloadsTotal: { inc: jest.fn() } } },
        ],
      }).compile();
      app = module.createNestApplication({ logger: false });
      let arrived: () => void;
      const waiting = new Promise<void>((resolve) => (arrived = resolve));
      app.use((_req: Request, res: Response, next: NextFunction) => {
        res.once('close', () => next());
        arrived();
      });
      await app.init();
      service = module.get(CompanionService);
      const stream = createReadStream(file);
      serve(stream);
      const released = closed(stream);

      const req = get(url());
      req.on('error', () => undefined);
      await waiting;
      req.destroy();

      expect(await released).toBe(true);
    });

    it('ends the response when the file cannot be read to the end', async () => {
      let sent = false;
      serve(
        new Readable({
          read() {
            if (sent) return;
            sent = true;
            this.push(Buffer.alloc(1024));
            setTimeout(() => this.destroy(new Error('read failed')), 50);
          },
        }),
      );

      const outcome = await new Promise<string>((resolve) => {
        const timer = setTimeout(() => resolve('still waiting'), 2000);
        const done = (value: string) => {
          clearTimeout(timer);
          resolve(value);
        };
        get(url(), (res: IncomingMessage) => {
          res.resume();
          res.once('aborted', () => done('cut off'));
          res.once('end', () => done('complete'));
        }).on('error', () => done('cut off'));
      });
      server.closeAllConnections();

      expect(outcome).toBe('cut off');
    });
  });
});

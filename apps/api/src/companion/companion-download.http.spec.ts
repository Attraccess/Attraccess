import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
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
});

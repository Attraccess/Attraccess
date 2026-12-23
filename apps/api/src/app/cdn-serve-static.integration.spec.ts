// The /cdn mount serves uploaded files straight from STORAGE_ROOT, next to the
// SQLite database. This pins down that @nestjs/serve-static (send) refuses
// encoded traversal out of the CDN root, with the same raw request paths that
// reached files through the plugin frontend route.
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ServeStaticModule } from '@nestjs/serve-static';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { request as httpRequest } from 'http';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { CDN_CONTENT_SECURITY_POLICY, cdnServeStaticOptions } from './cdn-serve-static';
import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../settings/server-settings';
import { rejectEmptyAuthorityTargets } from './empty-authority-target';

const SECRET = 'SECRET-2d81c6a0-outside-the-cdn-root';
const HTML = '<!doctype html><script>alert(document.domain)</script>';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(document.domain)"/>';
/** Files a member could have stored before uploads were re-encoded, plus a focus sidecar. */
const ACTIVE_FILES: Record<string, string> = {
  'x.html': HTML,
  'x.HTM': HTML,
  'x.svg': SVG,
  'x.xml': '<?xml version="1.0"?><a/>',
  'x.js': 'alert(1)',
  noextension: HTML,
  'image.png.focus.json': '{"x":0.5,"y":0.5}',
};
// The PNG signature is enough for the type check; nothing here decodes it.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('/cdn serve-static', () => {
  let storageRoot: string;
  let app: INestApplication;
  let port: number;

  function rawGetWithHeaders(
    path: string,
  ): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
    return new Promise((resolvePromise, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolvePromise({ status: res.statusCode ?? 0, body, headers: res.headers }));
      });
      req.on('error', reject);
      req.end();
    });
  }

  async function rawGet(path: string): Promise<{ status: number; body: string }> {
    const { status, body } = await rawGetWithHeaders(path);
    return { status, body };
  }

  beforeAll(async () => {
    storageRoot = mkdtempSync(join(tmpdir(), 'cdn-traversal-'));
    mkdirSync(join(storageRoot, 'cdn', 'resources', '1'), { recursive: true });
    writeFileSync(join(storageRoot, 'cdn', 'resources', '1', 'image.txt'), 'image');
    // Older uploads kept the client's extension, or none: whatever they hold must not run as a page.
    for (const [name, content] of Object.entries(ACTIVE_FILES)) {
      writeFileSync(join(storageRoot, 'cdn', 'resources', '1', name), content);
    }
    writeFileSync(join(storageRoot, 'cdn', 'resources', '1', 'logo.png'), PNG);
    writeFileSync(join(storageRoot, 'cdn', 'resources', '1', 'photo.JPEG'), PNG);
    writeFileSync(join(storageRoot, 'attraccess.sqlite'), SECRET);
    mkdirSync(join(storageRoot, 'docs'));
    writeFileSync(join(storageRoot, 'docs', 'index.html'), 'docs');

    // /docs is mounted as in AppModule: it keeps directory indexes, so only the host-less guard
    // stops a host-less target from reaching send without a path.
    @Module({
      imports: [
        ServeStaticModule.forRoot(cdnServeStaticOptions(join(storageRoot, 'cdn'), '/cdn'), {
          rootPath: join(storageRoot, 'docs'),
          serveRoot: '/docs',
          renderPath: '/__docs_noop__',
        }),
      ],
    })
    class CdnModule {}

    // NestFactory, not Test.createTestingModule: serve-static picks its loader from the
    // HTTP adapter while the module compiles, and a testing module has none yet.
    app = await NestFactory.create(CdnModule, { logger: false });
    // As in configureBootstrapHttp: registered before the mount attaches while the app initialises.
    app.use(rejectEmptyAuthorityTargets);
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
  }, 30_000);

  afterAll(async () => {
    if (app) await app.close();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  describe('response headers', () => {
    it.each(Object.keys(ACTIVE_FILES))('sends %s as an opaque download, never as a page or SVG', async (name) => {
      const res = await rawGetWithHeaders(`/cdn/resources/1/${name}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/octet-stream');
      expect(res.headers['content-disposition']).toBe('attachment');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBe(CDN_CONTENT_SECURITY_POLICY);
    });

    it.each([
      ['logo.png', 'image/png'],
      ['photo.JPEG', 'image/jpeg'],
    ])('serves the picture %s with its image type, inline, under the sandbox policy', async (name, type) => {
      const res = await rawGetWithHeaders(`/cdn/resources/1/${name}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(type);
      expect(res.headers['content-disposition']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBe(CDN_CONTENT_SECURITY_POLICY);
    });

    it('lets browsers keep pictures as long as Settings says now', async () => {
      useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, imageCacheMaxAgeDays: 0.5 });
      try {
        const res = await rawGetWithHeaders('/cdn/resources/1/logo.png');
        expect(res.headers['cache-control']).toBe('public, max-age=43200');
      } finally {
        useServerSettings(SERVER_SETTINGS_DEFAULTS);
      }
    });

    it('sets a policy that sandboxes the document and allows no script', () => {
      expect(CDN_CONTENT_SECURITY_POLICY).toMatch(/(^|; )sandbox($|;)/);
      expect(CDN_CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
      expect(CDN_CONTENT_SECURITY_POLICY).not.toContain('script-src');
    });
  });

  it('serves a file inside the CDN root', async () => {
    await expect(rawGet('/cdn/resources/1/image.txt')).resolves.toEqual({ status: 200, body: 'image' });
  });

  // The host-less guard must not catch a target that names a host, nor a scheme further along the URL.
  it.each([
    'http://localhost/cdn/resources/1/image.txt',
    'HTTP://u@localhost:1/cdn/resources/1/image.txt',
    '/cdn/resources/1/image.txt?next=file:///x',
  ])('still serves %s', async (path) => {
    await expect(rawGet(path)).resolves.toEqual({ status: 200, body: 'image' });
  });

  it('still serves the docs index', async () => {
    await expect(rawGet('http://localhost/docs/')).resolves.toEqual({ status: 200, body: 'docs' });
  });

  it.each([
    '/cdn/../attraccess.sqlite',
    '/cdn/..%2fattraccess.sqlite',
    '/cdn/%2e%2e/attraccess.sqlite',
    '/cdn/%2e%2e%2fattraccess.sqlite',
    '/cdn/resources/1/..%2f..%2f..%2fattraccess.sqlite',
    '/cdn/..%5cattraccess.sqlite',
    '/cdn/%252e%252e%252fattraccess.sqlite',
  ])('does not serve %s', async (path) => {
    const res = await rawGet(path);

    expect(res.status).not.toBe(200);
    expect(res.body).not.toContain(SECRET);
  });

  // Outside jest the index.html fallback answers these with the absolute path of the
  // missing index file. Jest's realm hides that message, so assert the router answers.
  // Absolute-form targets reach the mount directly when nothing normalises them in front of Node.
  it.each([
    '/cdn',
    '/cdn/missing.png',
    '/cdn/',
    '/cdn/resources/1/',
    'http://localhost/cdn/missing.png',
    'http://localhost:1/cdn/',
    'http:///cdn/missing.png',
    'http:///cdn',
    'http:///cdn/',
    'HTTP:///cdn',
    'HTTP:///cdn/',
    'HTTP:///cdn/resources/1/',
    'Http:///cdn/',
    'https:///cdn',
    'https:///cdn/',
    'HTTPS:///cdn/',
    'hTtPs:///cdn/missing.png',
    'http:///cdn/?x=1',
    'http://:80/cdn/',
    'http://:/cdn/',
    'http://@/cdn/',
    'http://u:p@/cdn/',
    'http://@:80/cdn/',
    'http://a@b@/cdn/',
    'http:///docs',
    'http:///docs/',
    'HTTP://:80/docs/',
    'http://u@/docs/',
  ])('answers %s from the router, not the index fallback', async (path) => {
    const res = await rawGet(path);

    expect(res.status).toBe(404);
    expect(JSON.parse(res.body)).toMatchObject({ message: `Cannot GET ${path}` });
    expect(res.body).not.toContain(storageRoot);
  });
});

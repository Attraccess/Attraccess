import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import config, { grapesjsMjmlGlobalThisPlugin, normalizeFederationFsUrlsPlugin } from './vite.config';

describe('normalizeFederationFsUrlsPlugin', () => {
  it('normalizes doubled /@fs/ slashes in the federation virtual module', () => {
    const plugin = normalizeFederationFsUrlsPlugin();
    const transform = plugin.transform;

    expect(typeof transform).toBe('function');
    const result = transform.call(
      {} as never,
      "get:()=> get(window.location.origin+'/@fs//Users/example/node_modules/.vite/react.js', remoteFrom)",
      '\0virtual:__federation__',
    );

    expect(result).toBe(
      "get:()=> get(window.location.origin+'/@fs/Users/example/node_modules/.vite/react.js', remoteFrom)",
    );
  });
});

describe('grapesjsMjmlGlobalThisPlugin', () => {
  const transform = (code: string, id: string) => {
    const hook = grapesjsMjmlGlobalThisPlugin().transform;
    if (typeof hook !== 'function') throw new Error('Expected a transform function');
    return hook.call({} as never, code, id) as { code: string } | undefined;
  };

  it('replaces the global-object shim of the installed grapesjs-mjml bundle with globalThis', () => {
    const file = createRequire(import.meta.url).resolve('grapesjs-mjml');
    expect(file).toMatch(/grapesjs-mjml[\\/]dist[\\/]index\.js$/);
    const result = transform(readFileSync(file, 'utf8'), file);
    expect(result?.code).not.toContain('new Function("return this")');
    expect(result?.code).toContain('r=r||globalThis');
  });

  it('leaves other modules alone and fails when the shim is gone', () => {
    expect(transform('new Function("return this")()', '/x/node_modules/grapesjs/dist/grapes.mjs')).toBeUndefined();
    expect(() => transform('var r=globalThis', '/x/node_modules/grapesjs-mjml/dist/index.js')).toThrow(
      /no longer contains/,
    );
  });
});

afterEach(() => vi.unstubAllEnvs());

it('configures development ports and proxies from the worktree launcher environment', async () => {
  vi.stubEnv('VITE_PORT', '4250');
  vi.stubEnv('VITE_PREVIEW_PORT', '4350');
  vi.stubEnv('VITE_API_PROXY_TARGET', 'http://localhost:3050');
  if (typeof config !== 'function') throw new Error('Expected a command-aware Vite configuration');
  const development = await config({ command: 'serve', mode: 'development' });
  expect(development.server).toMatchObject({
    port: 4250,
    host: '0.0.0.0',
    proxy: {
      '/api': { target: 'http://localhost:3050', changeOrigin: false, ws: true },
      '/.well-known': { target: 'http://localhost:3050', changeOrigin: false },
      '/cdn': { target: 'http://localhost:3050', changeOrigin: true },
    },
  });
  expect(development.preview?.port).toBe(4350);
  expect(development.worker?.format).toBe('es');
});

it('keeps build output separate from development-only proxies and uses default ports', async () => {
  vi.stubEnv('VITE_PORT', '');
  vi.stubEnv('VITE_PREVIEW_PORT', '');
  vi.stubEnv('VITE_API_PROXY_TARGET', '');
  if (typeof config !== 'function') throw new Error('Expected a command-aware Vite configuration');
  const build = await config({ command: 'build', mode: 'production' });
  expect(build.server?.port).toBe(4200);
  expect(build.server?.proxy).toBeUndefined();
  expect(build.preview?.port).toBe(4300);
  expect(build.build).toMatchObject({ outDir: '../../dist/apps/frontend', emptyOutDir: true, target: 'esnext' });
});

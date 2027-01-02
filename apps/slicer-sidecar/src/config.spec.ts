import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { idlesWithoutToken, loadConfig } from './config';

const TOKEN = 't'.repeat(40);

describe('configuration', () => {
  it('listens on loopback with plain HTTP by default and with HTTPS elsewhere', () => {
    expect(loadConfig({ SLICER_SIDECAR_AUTH_TOKEN: TOKEN })).toMatchObject({
      host: '127.0.0.1',
      port: 8582,
      tls: false,
    });
    expect(
      loadConfig({
        SLICER_SIDECAR_AUTH_TOKEN: TOKEN,
        SLICER_SIDECAR_BIND_HOST: '0.0.0.0',
        SLICER_SIDECAR_ALLOWED_HOSTS: 'Slicer, 10.0.0.2',
      }),
    ).toMatchObject({ tls: true, allowedHosts: ['slicer', '10.0.0.2'] });
  });

  it('reads the token from a file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'token-')), 'token');
    writeFileSync(file, `${TOKEN}\n`);
    expect(loadConfig({ SLICER_SIDECAR_AUTH_TOKEN_FILE: file }).token).toBe(TOKEN);
  });

  it('refuses a missing or weak token and wrong values', () => {
    for (const env of [
      {},
      { SLICER_SIDECAR_AUTH_TOKEN: 'short' },
      { SLICER_SIDECAR_AUTH_TOKEN: TOKEN, SLICER_SIDECAR_AUTH_TOKEN_FILE: '/nowhere' },
      { SLICER_SIDECAR_AUTH_TOKEN_FILE: '/nowhere' },
      { SLICER_SIDECAR_AUTH_TOKEN: TOKEN, SLICER_SIDECAR_PORT: 'x' },
      { SLICER_SIDECAR_AUTH_TOKEN: TOKEN, SLICER_SIDECAR_ALLOWED_HOSTS: 'http://x' },
    ])
      expect(() => loadConfig(env)).toThrow();
  });

  it('idles without a token only where it is shipped by default', () => {
    expect(idlesWithoutToken({ SLICER_SIDECAR_IDLE_WITHOUT_TOKEN: 'true' })).toBe(true);
    expect(idlesWithoutToken({ SLICER_SIDECAR_IDLE_WITHOUT_TOKEN: 'true', SLICER_SIDECAR_AUTH_TOKEN: TOKEN })).toBe(
      false,
    );
    expect(idlesWithoutToken({})).toBe(false);
  });
});

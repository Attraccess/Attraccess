// An npm install takes the plugin's manifest version from the published package, and a channel does not publish the
// repository version. This boots the packed bundle with what each channel really publishes (ATT-1374).
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import request from 'supertest';
import { STORAGE_SCHEMA_VERSION } from '@attraccess/matter-contract';
import { createSidecar, type Sidecar } from '../../../matter-sidecar/src/sidecar';
import { configWith } from '../../../matter-sidecar/src/testing/config';
import { simulatedPlatform } from '../../../matter-sidecar/src/testing/harness';
import { assertCompatible, type FileHeader } from '../backend/backup/format';
import { ADMIN, bootHost, type Host } from './host.test-utils';
import { Signal } from './signal.test-utils';
import matterPackage from '../package.json';

const TOKEN = 'published-version-token-0123456789abcdef012345';

/**
 * What the real publish script's `channelVersion()` makes of `version`. Never import that script into Jest: its
 * `import.meta.main` is true inside a Jest worker, so importing it would run its `main()`, which publishes plugins.
 * A `node -e` process has no main module, and the empty environment holds no run number or npm credentials.
 */
function publishedVersion(version: string, channel: string): string {
  const script = pathToFileURL(join(__dirname, '../../scripts/plugin-publish-plan.mjs')).href;
  const source =
    'const [script, version, channel] = process.argv.slice(1);' +
    'const { channelVersion } = await import(script);' +
    "process.stdout.write(channelVersion(version, channel, { runNumber: '1234', runAttempt: '1' }));";
  return execFileSync(process.execPath, ['--input-type=module', '-e', source, script, version, channel], {
    encoding: 'utf8',
    env: {},
  });
}

describe('Matter plugin as published to npm, against the real sidecar', () => {
  let host: Host | undefined;
  let sidecar: Sidecar;
  let url: string;

  beforeAll(async () => {
    sidecar = createSidecar({
      config: configWith({ authTokens: [TOKEN] }),
      loadPlatform: simulatedPlatform,
      logger: () => undefined,
    });
    url = `http://127.0.0.1:${(await sidecar.start()).port}`;
  });
  afterEach(async () => {
    await host?.close();
    host = undefined;
  });
  afterAll(async () => sidecar?.stop());

  it.each(['latest', 'next'])('the packed bundle published on "%s" connects and restores its backups', async (tag) => {
    const pluginVersion = publishedVersion(matterPackage.version, tag);
    host = await bootHost({ source: 'bundle', pluginVersion });
    const { connection } = host.service;
    const changed = new Signal();
    const unsubscribe = connection.onStateChange(() => changed.notify());

    await request(host.app.getHttpServer())
      .put('/api/matter/connection')
      .set(ADMIN)
      .send({ url, credential: TOKEN })
      .expect(200);
    // `connected` means the sidecar admitted versioned requests that carry the published version.
    await changed.until(
      `plugin ${pluginVersion} to be connected`,
      () => connection.status().state === 'connected' || connection.status().reason === 'incompatible',
      () => connection.status(),
    );
    unsubscribe();
    expect(connection.status()).toMatchObject({ state: 'connected', reason: null, lastError: null });

    const running = connection.status().sidecar;
    const header = {
      storageSchemaVersion: STORAGE_SCHEMA_VERSION,
      pluginMigration: 'Installed1',
      pluginVersion,
      sidecarVersion: running?.sidecar,
      matterJsVersion: running?.matterJs,
    } as FileHeader;
    expect(() => assertCompatible(header, { pluginMigration: 'Installed1' })).not.toThrow();
  });
});

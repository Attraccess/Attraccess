import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encryptToken, sessionSecretKeyring } from '../../../scripts/lib/main-secret.mjs';
import { createSqliteSource } from './sqlite-source';
import { inspectPendingSqlite } from './sqlite-precheck';

describe('inspectPendingSqlite', () => {
  const own = sessionSecretKeyring('own-secret');
  const other = sessionSecretKeyring('other-secret');
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'sqlite-precheck-'));
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  async function fileWith(...values: string[]) {
    const file = join(directory, 'attraccess.sqlite');
    const source = await createSqliteSource(file).initialize();
    await source.query('CREATE TABLE "setting" ("id" integer PRIMARY KEY, "value" text)');
    for (const value of values) await source.query('INSERT INTO "setting" ("value") VALUES (?)', [value]);
    await source.destroy();
    return file;
  }

  it('reports no installation without a file', async () => {
    await expect(inspectPendingSqlite([own], join(directory, 'missing.sqlite'))).resolves.toEqual({
      state: 'none',
      closed: [],
    });
  });

  it('reports plain data when nothing is encrypted, also for text that only starts like a token', async () => {
    await expect(inspectPendingSqlite([own], await fileWith('text', 'v1.2 notes'))).resolves.toEqual({
      state: 'plain',
      closed: [],
    });
  });

  it('reports whether one of the secrets opens the data', async () => {
    const file = await fileWith(encryptToken(own.content, 'smtp password'));

    await expect(inspectPendingSqlite([other, own], file)).resolves.toEqual({ state: 'readable', closed: [] });
    await expect(inspectPendingSqlite([other], file)).resolves.toMatchObject({ state: 'unreadable' });
    await expect(inspectPendingSqlite([], file)).resolves.toMatchObject({ state: 'unreadable' });
  });

  it('names the values that stay closed when only a part opens, so the import does not start', async () => {
    const file = await fileWith(encryptToken(own.content, 'smtp password'), encryptToken(other.content, 'license'));

    await expect(inspectPendingSqlite([own], file)).resolves.toEqual({ state: 'readable', closed: ['setting.value'] });
  });
});

import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { withAdmin } from './test-database-server';

jest.setTimeout(120_000);

describe('a Jest run whose spec leaks', () => {
  it('stays green, removes the database and names the spec', async () => {
    // In one process, as for a single spec: dropping the database cuts a connection of the very process that drops it.
    const { stderr } = await promisify(execFile)(process.execPath, [
      require.resolve('jest/bin/jest'),
      `--config=${join(__dirname, '..', '..', 'jest.config.ts')}`,
      '--testMatch=**/leaking-spec.test-fixture.ts',
      '--coverage=false',
      '--runInBand',
      '--forceExit',
    ]);

    expect(stderr).toContain('1 passed, 1 total');
    const [, name] =
      /leaking-spec\.test-fixture\.ts left 1 test database\(s\) behind; removed: (att_t_\w+)/.exec(stderr) ?? [];
    expect(name).toBeDefined();
    const { rowCount } = await withAdmin((admin) =>
      admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]),
    );
    expect(rowCount).toBe(0);
  });
});

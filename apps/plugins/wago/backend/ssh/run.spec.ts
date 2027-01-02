import { run } from './run';

describe('running a local command', () => {
  afterEach(() => delete process.env.WAGO_SPEC_SERVER_SECRET);

  it('gives it none of the server environment beyond what a shell needs', async () => {
    process.env.WAGO_SPEC_SERVER_SECRET = 'database-password';
    const { code, stdout } = await run('env', [], { timeoutMs: 10_000, env: { SSH_ASKPASS_REQUIRE: 'force' } });
    expect(code).toBe(0);
    expect(stdout).not.toContain('database-password');
    expect(stdout).toContain('PATH=');
    expect(stdout).toContain('SSH_ASKPASS_REQUIRE=force');
  });
});

import { spawnSync } from 'node:child_process';
import { managedAccountPreflight } from '../runtime/managed/provisioning/provision';
import { requireAll } from './scripts';

const run = (checks: string) =>
  spawnSync(
    '/bin/sh',
    ['-c', `set -eu\nfail() { echo "$1"; exit 1; }\n${requireAll(checks, 'controller-tools')}\necho passed`],
    { encoding: 'utf8' },
  ).stdout.trim();

describe('the checks before a controller is erased', () => {
  it('passes when every check does', () => expect(run('true\ntrue')).toBe('passed'));

  it('refuses when any check fails, not only the last one', () => {
    expect(run('false\ntrue')).toBe('controller-tools');
    expect(run('command -v attraccess-no-such-tool >/dev/null\ntrue')).toBe('controller-tools');
  });

  it('refuses a controller that lacks an account tool', () => {
    expect(run(`command() { test "$2" != groupadd; }\n${managedAccountPreflight}`)).toBe('controller-tools');
  });
});

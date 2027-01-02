import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import hardenScript from './harden.sh';

describe('harden.sh', () => {
  let root: string;
  const file = (name: string, content: string, mode = 0o644) => {
    mkdirSync(join(root, name, '..'), { recursive: true });
    writeFileSync(join(root, name), content);
    chmodSync(join(root, name), mode);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wago-harden-'));
    file('etc/passwd', 'root:x:0:0:root:/root:/bin/sh\n');
    file('etc/dropbear/dropbear.conf', 'PASSWORD_LOGIN=true\n');
    file('etc/init.d/dropbear', '#!/bin/sh\nexit 0\n', 0o755);
    mkdirSync(join(root, 'root'), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** `command -v setsid` finds nothing, as on the CC100. */
  const stubs = `passwd() { cat >/dev/null; }\nsync() { :; }\ncommand() { test "$2" != setsid; }\n`;
  const harden = (tools = stubs) => {
    const vars = `root='${root}'; public_key='ssh-ed25519 AAAA'; password=secret; comment=attraccess\n`;
    return spawnSync('sh', ['-c', `${tools}${vars}${hardenScript}`], { encoding: 'utf8' });
  };
  const read = (name: string) => readFileSync(join(root, name), 'utf8');
  const KEYS = 'root/.ssh/authorized_keys';
  const POLICY = 'etc/dropbear/dropbear.conf';

  it('installs the key and ends password login on firmware without setsid', () => {
    expect(harden().status).toBe(0);
    expect(read(KEYS)).toBe('ssh-ed25519 AAAA attraccess\n');
    expect(read(POLICY)).toBe('PASSWORD_LOGIN=false\n');
  });

  it('leaves no other key for root, in a file only root can read', () => {
    file(KEYS, 'ssh-rsa FOREIGN somebody\nssh-ed25519 TEMPORARY attraccess-setup\n');
    expect(harden().status).toBe(0);
    expect(read(KEYS)).toBe('ssh-ed25519 AAAA attraccess\n');
    expect(statSync(join(root, KEYS)).mode & 0o777).toBe(0o600);
    expect(statSync(join(root, 'root/.ssh')).mode & 0o777).toBe(0o700);
  });

  it('adds the password policy to a file without one and keeps its other settings', () => {
    file(POLICY, 'ROOT_LOGIN=true\nPORT=22\n');
    expect(harden().status).toBe(0);
    expect(read(POLICY)).toBe('ROOT_LOGIN=true\nPORT=22\nPASSWORD_LOGIN=false\n');
  });

  it('keeps password login when the new password could not be set', () => {
    expect(harden(stubs.replace('cat >/dev/null;', 'cat >/dev/null; return 1;')).status).not.toBe(0);
    expect(read(POLICY)).toBe('PASSWORD_LOGIN=true\n');
    // The new key is stored already, so Attraccess still gets in.
    expect(read(KEYS)).toBe('ssh-ed25519 AAAA attraccess\n');
  });

  it.each([POLICY, 'etc/init.d/dropbear'])('changes nothing on a controller without %s', (missing) => {
    file(KEYS, 'ssh-ed25519 TEMPORARY attraccess-setup\n');
    rmSync(join(root, missing));
    const result = harden(`passwd() { touch '${root}/password-changed'; }\n`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('WAGO_SETUP_FAIL=controller-tools');
    expect(read(KEYS)).toBe('ssh-ed25519 TEMPORARY attraccess-setup\n');
    expect(existsSync(join(root, 'password-changed'))).toBe(false);
  });
});

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  it('installs the key and ends password login on firmware without setsid', () => {
    const vars = `root='${root}'; public_key='ssh-ed25519 AAAA'; password=secret; comment=attraccess\n`;
    // `command -v setsid` finds nothing, as on the CC100.
    const stubs = `passwd() { cat >/dev/null; }\nsync() { :; }\ncommand() { test "$2" != setsid; }\n`;
    const result = spawnSync('sh', ['-c', `${stubs}${vars}${hardenScript}`], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'root/.ssh/authorized_keys'), 'utf8')).toBe('ssh-ed25519 AAAA attraccess\n');
    expect(readFileSync(join(root, 'etc/dropbear/dropbear.conf'), 'utf8')).toBe('PASSWORD_LOGIN=false\n');
  });
});

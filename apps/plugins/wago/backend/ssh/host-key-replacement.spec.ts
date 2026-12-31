import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { KeyLine } from './host-identity';
import {
  hardwareIdFor,
  HOST_KEY_REPLACEMENT_FAILED,
  HOST_KEY_REPLACEMENT_MISMATCH,
  hostKeyListScript,
  hostKeyRebootScript,
  hostKeyRegenerationScript,
  hostKeyReloadScript,
  parseHostKeyList,
  REBOOT_WAIT_MS,
  RELOAD_WAIT_MS,
  replacePlaceholderHostKeys,
  type HostKeyReplacementPorts,
} from './host-key-replacement';

const PLACEHOLDER = {
  ed25519: 'SHA256:K1WQBPX6U6ANQnylvrza5bAXetM7KtYn6qj/x0PvZhM',
  ecdsa: 'SHA256:JCfoAJTiw+xsVN0MzlOimCGa1CgeK+fwKcxke1b9ME8',
  rsa: 'SHA256:Tq3usuUISJsOTfM2r1IQ47mOYhoeyCQpboolifZlxrw',
};
const ALGORITHM = { ed25519: 'ssh-ed25519', ecdsa: 'ecdsa-sha2-nistp256', rsa: 'ssh-rsa' } as const;
type Type = keyof typeof ALGORITHM;

/**
 * Runs a generated script against a fixture root. `dropbearkey` is a shell function (it wins over the script's fixed
 * PATH): `-y` prints the file's content as the public key, `-t` writes `new<type>` into the file and, like current
 * Dropbear releases, its public key into `<file>.pub`.
 */
function runScript(script: string, root: string) {
  // Shell functions share the script's variables, so the fake's own are prefixed.
  const fake = `dropbearkey() {
  _mode=; _file=; _type=
  while test $# -gt 0; do case "$1" in -y) _mode=y ;; -t) _type=$2; shift ;; -f) _file=$2; shift ;; esac; shift; done
  if test "$_mode" = y; then printf 'Public key portion is:\\n%s %s root@cc100\\nFingerprint: x\\n' "$(head -n1 "$_file" | cut -d' ' -f1)" "$(head -n1 "$_file" | cut -d' ' -f2)"; return; fi
  printf '%s new%s\\n' "$(alg "$_type")" "$_type" > "$_file"
  printf '%s new%s root@cc100\\n' "$(alg "$_type")" "$_type" > "$_file.pub"
}
alg() { case "$1" in ed25519) echo ssh-ed25519 ;; ecdsa) echo ecdsa-sha2-nistp256 ;; rsa) echo ssh-rsa ;; esac; }
`;
  return spawnSync('sh', ['-c', fake + script], { encoding: 'utf8' });
}

describe('host-key scripts on a CC100 file layout', () => {
  let root: string;
  const keyFile = (type: Type) => join(root, 'etc/dropbear', `dropbear_${type}_host_key`);
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wago-hostkeys-'));
    mkdirSync(join(root, 'etc/dropbear'), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('lists the public key of every regular key file and skips missing files and links', () => {
    writeFileSync(keyFile('ed25519'), 'ssh-ed25519 AAAAplaceholderEd\n');
    writeFileSync(join(root, 'elsewhere'), 'ssh-rsa AAAAlinked\n');
    symlinkSync(join(root, 'elsewhere'), keyFile('rsa'));
    const result = runScript(hostKeyListScript(root), root);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('ed25519 ssh-ed25519 AAAAplaceholderEd\nEND\n');
    expect(parseHostKeyList(result.stdout)).toEqual([{ type: 'ed25519', line: 'ssh-ed25519 AAAAplaceholderEd' }]);
  });

  it('replaces only the named key files, root-only, and prints every key afterwards', () => {
    writeFileSync(keyFile('ed25519'), 'ssh-ed25519 AAAAgenuine\n');
    writeFileSync(keyFile('rsa'), 'ssh-rsa AAAAplaceholder\n');
    const result = runScript(hostKeyRegenerationScript(['rsa'], root), root);
    expect(result.status).toBe(0);
    expect(readFileSync(keyFile('rsa'), 'utf8')).toBe('ssh-rsa newrsa\n');
    expect(readFileSync(keyFile('ed25519'), 'utf8')).toBe('ssh-ed25519 AAAAgenuine\n');
    expect(lstatSync(keyFile('rsa')).mode & 0o777).toBe(0o400);
    // Only the key files stay: no `.new` key or `.pub` file that dropbearkey wrote next to it.
    expect(readdirSync(join(root, 'etc/dropbear')).sort()).toEqual([
      'dropbear_ed25519_host_key',
      'dropbear_rsa_host_key',
    ]);
    expect(parseHostKeyList(result.stdout)).toEqual([
      { type: 'ed25519', line: 'ssh-ed25519 AAAAgenuine' },
      { type: 'rsa', line: 'ssh-rsa newrsa' },
    ]);
  });

  it('refuses to write through a linked key file', () => {
    writeFileSync(join(root, 'elsewhere'), 'ssh-rsa AAAAlinked\n');
    symlinkSync(join(root, 'elsewhere'), keyFile('rsa'));
    expect(runScript(hostKeyRegenerationScript(['rsa'], root), root).status).not.toBe(0);
    expect(readFileSync(join(root, 'elsewhere'), 'utf8')).toBe('ssh-rsa AAAAlinked\n');
  });

  it('rejects key types outside the Dropbear files', () => {
    expect(() => hostKeyRegenerationScript([])).toThrow();
    expect(() => hostKeyRegenerationScript(['dss' as Type])).toThrow();
  });

  it('restarts Dropbear and reboots from detached processes that outlive the SSH session', () => {
    for (const script of [hostKeyReloadScript(), hostKeyRebootScript()]) {
      expect(spawnSync('sh', ['-n', '-c', script]).status).toBe(0);
      expect(script.replace(/\n/g, ' ')).toMatch(/nohup .*sh -c '.*' <\/dev\/null >\/dev\/null 2>&1 7>&- 9>&- &/);
    }
    expect(hostKeyReloadScript()).toContain('/etc/init.d/dropbear restart');
    expect(hostKeyReloadScript()).toContain('/sbin/reboot');
  });
});

describe('the detached Dropbear reload on a CC100 file layout', () => {
  let root: string;
  let bin: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wago-reload-'));
    bin = mkdtempSync(join(tmpdir(), 'wago-reload-bin-'));
    for (const dir of ['etc/init.d', 'proc/net', 'sbin', 'var/run']) mkdirSync(join(root, dir), { recursive: true });
    // No real waiting: the worker's sleeps return at once.
    writeFileSync(join(bin, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    writeFileSync(join(root, 'sbin/reboot'), `#!/bin/sh\necho reboot >> '${root}/calls'\n`, { mode: 0o755 });
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  /** Dropbear's init script: it records the call and writes the `/proc/net/tcp` table it leaves behind. */
  const dropbear = (table: string) => {
    writeFileSync(join(root, 'tcp'), `  sl  local_address rem_address   st\n${table}`);
    writeFileSync(
      join(root, 'etc/init.d/dropbear'),
      `#!/bin/sh\necho "$1" >> '${root}/calls'\ncp '${root}/tcp' '${root}/proc/net/tcp'\n`,
      { mode: 0o755 },
    );
  };
  async function calls(expected: number) {
    const read = () =>
      existsSync(join(root, 'calls')) ? readFileSync(join(root, 'calls'), 'utf8').trim().split('\n') : [];
    for (let i = 0; i < 200 && read().length < expected; i++) await new Promise((resolve) => setTimeout(resolve, 25));
    // Give a worker that would go on to the next step the time to do so.
    await new Promise((resolve) => setTimeout(resolve, 200));
    return read();
  }
  const run = () =>
    spawnSync('sh', ['-c', hostKeyReloadScript(root)], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });

  it('restarts Dropbear and stops once it listens on port 22', async () => {
    dropbear('   0: 00000000:0016 00000000:0000 0A 00000000:00000000\n');
    expect(run().stdout).toBe('OK\n');
    expect(await calls(1)).toEqual(['restart']);
  });

  it('starts Dropbear again and then restarts the controller when nothing listens on port 22', async () => {
    // A listener on port 80 and an established connection to port 22 do not count.
    dropbear(
      '   0: 00000000:0050 00000000:0000 0A 00000000:00000000\n   1: 0100007F:0016 0200007F:9C40 01 00000000:00000000\n',
    );
    expect(run().stdout).toBe('OK\n');
    expect(await calls(3)).toEqual(['restart', 'start', 'reboot']);
  });
});

describe('parsing the key list', () => {
  it.each([
    ['no end marker', 'ed25519 ssh-ed25519 AAAA\n'],
    ['output after the end marker', 'END\nnoise\n'],
    ['an unknown type', 'dss ssh-dss AAAA\nEND\n'],
    ['a shell error', 'sh: dropbearkey: not found\nEND\n'],
    ['a duplicate type', 'rsa ssh-rsa AAAA\nrsa ssh-rsa BBBB\nEND\n'],
  ])('fails without echoing the output on %s', (_, output) => {
    expect(() => parseHostKeyList(output)).toThrow(HOST_KEY_REPLACEMENT_FAILED);
    try {
      parseHostKeyList(output);
    } catch (error) {
      expect(String(error)).not.toMatch(/AAAA|noise|not found/);
    }
  });
});

describe('replacing the placeholder keys', () => {
  const key = (type: Type, fingerprint: string): KeyLine => ({
    line: `${ALGORITHM[type]} ${Buffer.from(fingerprint).toString('base64')}`,
    type: ALGORITHM[type],
    bits: type === 'rsa' ? 3072 : 256,
    fingerprint,
  });
  const listing = (keys: Partial<Record<Type, string>>) =>
    `${Object.entries(keys)
      .map(([type, fingerprint]) => `${type} ${key(type as Type, fingerprint as string).line}`)
      .join('\n')}\nEND\n`;

  /** A controller: its key files, and what its Dropbear serves after each step. */
  function controller(options: {
    files: Partial<Record<Type, string>>;
    regenerated?: Partial<Record<Type, string>>;
    servedAfterReload?: Partial<Record<Type, string>>[];
    servedAfterReboot?: Partial<Record<Type, string>>;
    /** The reload request fails although Dropbear restarts (e.g. the restart ends the SSH session early). */
    reloadRequestFails?: boolean;
  }) {
    let clock = 0;
    let phase: 'before' | 'reload' | 'reboot' = 'before';
    let reloadScans = 0;
    const scripts: string[] = [];
    const ports: HostKeyReplacementPorts = {
      runRoot: jest.fn(async (script: string) => {
        scripts.push(script);
        if (script === hostKeyListScript()) return listing(options.files);
        if (script.startsWith('set -eu\nPATH=/usr/sbin:/usr/bin:/sbin:/bin\numask 077'))
          return listing({ ...options.files, ...options.regenerated });
        if (script === hostKeyReloadScript()) {
          phase = 'reload';
          if (options.reloadRequestFails) throw new Error('connection lost');
        }
        if (script === hostKeyRebootScript()) phase = 'reboot';
        return 'OK\n';
      }),
      fingerprint: jest.fn(async (lines: string[]) =>
        lines.map((line) => {
          const [algorithm, blob] = line.split(' ');
          const type = (Object.keys(ALGORITHM) as Type[]).find((name) => ALGORITHM[name] === algorithm) as Type;
          return key(type, Buffer.from(blob, 'base64').toString());
        }),
      ),
      scan: jest.fn(async () => {
        let served: Partial<Record<Type, string>> = options.files;
        if (phase === 'reload') {
          const steps = options.servedAfterReload ?? [{ ...options.files, ...options.regenerated }];
          served = steps[Math.min(reloadScans++, steps.length - 1)];
        }
        if (phase === 'reboot') served = options.servedAfterReboot ?? {};
        return Object.entries(served).map(([type, fingerprint]) => key(type as Type, fingerprint as string));
      }),
      sleep: jest.fn(async (ms: number) => {
        clock += ms;
      }),
      starting: jest.fn(async () => undefined),
      created: jest.fn(async () => undefined),
      now: () => clock,
    };
    return { ports, scripts };
  }

  it('replaces every placeholder and pins the new Ed25519 key when the pin was a placeholder (FW31)', async () => {
    const { ports, scripts } = controller({
      files: { ed25519: PLACEHOLDER.ed25519, ecdsa: PLACEHOLDER.ecdsa, rsa: PLACEHOLDER.rsa },
      regenerated: { ed25519: 'SHA256:newEd', ecdsa: 'SHA256:newEc', rsa: 'SHA256:newRsa' },
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).resolves.toEqual({
      fingerprint: 'SHA256:newEd',
      family: 'ed25519',
      label: 'Ed25519',
    });
    expect(ports.starting).toHaveBeenCalledTimes(1);
    // Pinned before the restart, so a retry reaches the controller once it serves the new key.
    expect(ports.created).toHaveBeenCalledWith(expect.objectContaining({ fingerprint: 'SHA256:newEd' }));
    expect(jest.mocked(ports.created).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(ports.runRoot).mock.invocationCallOrder[2],
    );
    expect(scripts[1]).toBe(hostKeyRegenerationScript(['ed25519', 'ecdsa', 'rsa']));
    expect(scripts).toContain(hostKeyReloadScript());
    expect(scripts).not.toContain(hostKeyRebootScript());
  });

  it('replaces every placeholder file, not only the pinned one, when genuine keys sit next to them', async () => {
    const { ports, scripts } = controller({
      files: { ed25519: PLACEHOLDER.ed25519, ecdsa: 'SHA256:genuineEc', rsa: PLACEHOLDER.rsa },
      regenerated: { ed25519: 'SHA256:newEd', rsa: 'SHA256:newRsa' },
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).resolves.toMatchObject({
      fingerprint: 'SHA256:newEd',
    });
    expect(scripts[1]).toBe(hostKeyRegenerationScript(['ed25519', 'rsa']));
  });

  it('does nothing for a genuine pin, without logging in', async () => {
    const { ports, scripts } = controller({ files: { ed25519: 'SHA256:genuineEd', rsa: PLACEHOLDER.rsa } });
    await expect(replacePlaceholderHostKeys('SHA256:genuineEd', ports)).resolves.toBeNull();
    expect(scripts).toEqual([]);
    expect(ports.starting).not.toHaveBeenCalled();
  });

  it('only reloads Dropbear when the key files are already genuine but it still serves a placeholder', async () => {
    const { ports, scripts } = controller({
      files: { ed25519: 'SHA256:fileEd' },
      servedAfterReload: [{ ed25519: 'SHA256:fileEd' }],
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).resolves.toMatchObject({
      fingerprint: 'SHA256:fileEd',
    });
    expect(scripts).toEqual([hostKeyListScript(), hostKeyReloadScript()]);
  });

  it('waits while Dropbear restarts and the controller is briefly unreachable', async () => {
    const { ports } = controller({
      files: { ed25519: PLACEHOLDER.ed25519 },
      regenerated: { ed25519: 'SHA256:newEd' },
      servedAfterReload: [{ ed25519: PLACEHOLDER.ed25519 }, {}, { ed25519: 'SHA256:newEd' }],
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).resolves.toMatchObject({
      fingerprint: 'SHA256:newEd',
    });
  });

  it('keeps waiting when the reload request fails after the new key was pinned', async () => {
    const { ports, scripts } = controller({
      files: { ed25519: PLACEHOLDER.ed25519 },
      regenerated: { ed25519: 'SHA256:newEd' },
      reloadRequestFails: true,
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).resolves.toMatchObject({
      fingerprint: 'SHA256:newEd',
    });
    expect(ports.created).toHaveBeenCalledTimes(1);
    expect(scripts).not.toContain(hostKeyRebootScript());
  });

  it('restarts the controller when the reload request fails and Dropbear keeps serving the placeholder', async () => {
    const { ports, scripts } = controller({
      files: { ed25519: PLACEHOLDER.ed25519 },
      regenerated: { ed25519: 'SHA256:newEd' },
      reloadRequestFails: true,
      servedAfterReload: [{ ed25519: PLACEHOLDER.ed25519 }],
      servedAfterReboot: { ed25519: 'SHA256:newEd' },
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).resolves.toMatchObject({
      fingerprint: 'SHA256:newEd',
    });
    expect(scripts).toContain(hostKeyRebootScript());
  });

  it('restarts the controller when Dropbear keeps serving the placeholder', async () => {
    const { ports, scripts } = controller({
      files: { ed25519: PLACEHOLDER.ed25519 },
      regenerated: { ed25519: 'SHA256:newEd' },
      servedAfterReload: [{ ed25519: PLACEHOLDER.ed25519 }],
      servedAfterReboot: { ed25519: 'SHA256:newEd' },
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).resolves.toMatchObject({
      fingerprint: 'SHA256:newEd',
    });
    expect(scripts).toContain(hostKeyRebootScript());
  });

  it('fails with the fixed message when the controller does not come back with the new key', async () => {
    const { ports } = controller({
      files: { ed25519: PLACEHOLDER.ed25519 },
      regenerated: { ed25519: 'SHA256:newEd' },
      servedAfterReload: [{}],
      servedAfterReboot: {},
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).rejects.toThrow(HOST_KEY_REPLACEMENT_FAILED);
    expect(ports.sleep).toHaveBeenCalled();
    const waited = jest.mocked(ports.sleep).mock.calls.reduce((sum, [ms]) => sum + ms, 0);
    expect(waited).toBeGreaterThanOrEqual(RELOAD_WAIT_MS + REBOOT_WAIT_MS);
  });

  it('refuses a key the controller did not create, never pinning it', async () => {
    const { ports } = controller({
      files: { ed25519: PLACEHOLDER.ed25519 },
      regenerated: { ed25519: 'SHA256:newEd' },
      servedAfterReload: [{ ed25519: 'SHA256:someoneElse' }],
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).rejects.toThrow(HOST_KEY_REPLACEMENT_MISMATCH);
  });

  it('fails when a key file still holds a placeholder after regeneration', async () => {
    const { ports } = controller({
      files: { ed25519: PLACEHOLDER.ed25519 },
      regenerated: { ed25519: PLACEHOLDER.ed25519 },
    });
    await expect(replacePlaceholderHostKeys(PLACEHOLDER.ed25519, ports)).rejects.toThrow(HOST_KEY_REPLACEMENT_FAILED);
  });
});

describe('hardware id', () => {
  it('derives the same id from the same pinned key', () => {
    expect(hardwareIdFor('SHA256:lkJAzWDmGZfCN4qKI0U8qVR8XuYKXgLy20UOjHOYEX8')).toBe('cc100-21540b1cdfa10508');
  });
});

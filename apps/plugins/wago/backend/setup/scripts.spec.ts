import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  blinkScript,
  installKeyScript,
  precheckScript,
  removeKeyScript,
  requireAll,
  resetScript,
  SSH_ACCESS_PREFLIGHT,
} from './scripts';

jest.mock('../runtime/decommission', () => ({
  ...jest.requireActual('../runtime/decommission'),
  runtimeRemovalScript: () => 'echo removed >> /tmp/calls',
}));

describe('the checks before a controller is erased', () => {
  const run = (checks: string) =>
    spawnSync(
      '/bin/sh',
      ['-c', `set -eu\nfail() { echo "$1"; exit 1; }\n${requireAll(checks, 'controller-tools')}\necho passed`],
      { encoding: 'utf8' },
    ).stdout.trim();

  it('passes when every check does', () => expect(run('true\ntrue')).toBe('passed'));

  it('refuses when any check fails, not only the last one', () => {
    expect(run('false\ntrue')).toBe('controller-tools');
    expect(run('command -v attraccess-no-such-tool >/dev/null\ntrue')).toBe('controller-tools');
  });

  it('refuses a controller whose SSH access cannot be secured', () => {
    expect(run(`command() { test "$3" != setsid && test "$2" != setsid; }\n${SSH_ACCESS_PREFLIGHT}`)).toBe(
      'controller-tools',
    );
  });
});

describe('the setup scripts on a controller', () => {
  let root: string;
  const path = (name: string) => join(root, name);
  const read = (name: string) => readFileSync(path(name), 'utf8');
  const file = (name: string, content: string, mode = 0o644) => {
    mkdirSync(dirname(path(name)), { recursive: true });
    writeFileSync(path(name), content);
    chmodSync(path(name), mode);
  };
  const tool = (name: string, body: string) => file(`bin/${name}`, `#!/bin/sh\n${body}\n`, 0o755);
  /** Runs a script with the controller's absolute paths moved into the fixture directory. */
  const run = (script: string) =>
    spawnSync('/bin/sh', ['-s'], {
      encoding: 'utf8',
      input: script
        .replaceAll('PATH=/usr/sbin:/usr/bin:/sbin:/bin', `PATH='${path('bin')}':'${process.env.PATH}'`)
        .replace(/(?<![\w$"'.}-]|\/usr)\/(etc|home|tmp|sys|sbin|usr\/sbin|var\/run|proc)(?=\/)/g, `${root}/$1`)
        .replace(/(?<=")\/(etc|sys)(?=\/)/g, `${root}/$1`),
    });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wago-setup-scripts-'));
    for (const name of ['bin', 'tmp', 'etc/rc.d', 'home/root']) mkdirSync(path(name), { recursive: true });
    file('etc/passwd', `root:x:0:0::${path('home/root')}:/bin/sh\n`);
    file('etc/group', 'root:x:0:\n');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const KEYS = 'home/root/.ssh/authorized_keys';

  it.each(['ssh-ed25519 AAAA person', 'ssh-ed25519 AAAA person\n', ''])(
    'adds and removes its temporary key and keeps every other one: %j',
    (own) => {
      if (own) file(KEYS, own, 0o600);
      for (const key of ['ssh-ed25519 FIRST', 'ssh-ed25519 SECOND']) expect(run(installKeyScript(key)).status).toBe(0);
      const person = own.trim();
      expect(read(KEYS).split('\n').filter(Boolean)).toEqual([
        ...(person ? [person] : []),
        'ssh-ed25519 SECOND attraccess-setup',
      ]);
      expect(run(removeKeyScript()).status).toBe(0);
      expect(read(KEYS).trim()).toBe(person);
    },
  );

  const MANAGEMENT = 'etc/attraccess-wago-management';

  it('opens password login again after an earlier management, and restarts SSH only when that is needed', () => {
    tool('nohup', `echo reload >> '${path('tmp/calls')}'`);
    file('etc/init.d/dropbear', '#!/bin/sh\n# restricted\n', 0o755);
    file(`${MANAGEMENT}/dropbear.previous`, '#!/bin/sh\n# factory\n', 0o700);
    const reset = () => {
      const result = run(resetScript());
      expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
      // The reload is detached.
      spawnSync('sleep', ['0.3']);
      return read('tmp/calls').trim().split('\n');
    };
    expect(reset()).toEqual(['removed', 'reload']);
    expect(read('etc/init.d/dropbear')).toContain('factory');
    expect(existsSync(path(MANAGEMENT))).toBe(false);
    expect(reset()).toEqual(['removed', 'reload', 'removed']);
  });

  it('still restarts SSH when the reset was interrupted after it restored the policy', () => {
    tool('nohup', `echo reload >> '${path('tmp/calls')}'`);
    file('etc/init.d/dropbear', '#!/bin/sh\n# factory\n', 0o755);
    file(`${MANAGEMENT}/dropbear.previous`, '#!/bin/sh\n# factory\n', 0o700);
    file(`${MANAGEMENT}/dropbear.reload`, '');
    expect(run(resetScript()).status).toBe(0);
    spawnSync('sleep', ['0.3']);
    expect(read('tmp/calls').trim().split('\n')).toEqual(['removed', 'reload']);
  });

  it('does not restart SSH when its policy was never changed', () => {
    tool('nohup', `echo reload >> '${path('tmp/calls')}'`);
    file('etc/init.d/dropbear', '#!/bin/sh\n# factory\n', 0o755);
    file(`${MANAGEMENT}/dropbear.previous`, '#!/bin/sh\n# factory\n', 0o700);
    expect(run(resetScript()).status).toBe(0);
    spawnSync('sleep', ['0.3']);
    expect(read('tmp/calls').trim()).toBe('removed');
  });

  it('opens password login again and removes the access key; only a removal removes every key it added', () => {
    tool('nohup', `echo reload >> '${path('tmp/calls')}'`);
    tool('passwd', `cat > '${path('tmp/password')}'`);
    file('etc/init.d/dropbear', '#!/bin/sh\n', 0o755);
    file(KEYS, 'ssh-ed25519 PERSON\nssh-ed25519 OLD attraccess-access\nssh-ed25519 NOW attraccess-setup\n', 0o600);
    file('etc/dropbear/dropbear.conf', 'PORT=22\nPASSWORD_LOGIN=false\n');
    expect(run(resetScript()).status).toBe(0);
    spawnSync('sleep', ['0.3']);
    expect(read('etc/dropbear/dropbear.conf')).toBe('PORT=22\nPASSWORD_LOGIN=true\n');
    expect(read(KEYS)).toBe('ssh-ed25519 PERSON\nssh-ed25519 NOW attraccess-setup\n');
    expect(read('tmp/calls').trim().split('\n')).toEqual(['removed', 'reload']);
    expect(existsSync(path('tmp/password'))).toBe(false);

    expect(run(resetScript({ release: true })).status).toBe(0);
    expect(read(KEYS)).toBe('ssh-ed25519 PERSON\n');
    expect(read('tmp/password')).toBe('wago\nwago\n');
  });

  const LED = 'sys/devices/platform/led/leds';

  it('blinks the RUN light and restores what it showed', () => {
    tool(
      'sleep',
      `cat '${path(`${LED}/run-green/brightness`)}' >> '${path('tmp/seen')}'; echo >> '${path('tmp/seen')}'`,
    );
    for (const [name, value] of [
      ['run-green', '255'],
      ['run-red', '7'],
    ])
      file(`${LED}/${name}/brightness`, value);
    file(`${LED}/run-green/max_brightness`, '255');
    expect(run(blinkScript(4)).status).toBe(0);
    expect(read('tmp/seen').trim().split('\n')).toEqual(['255', '0', '255', '0']);
    expect(read(`${LED}/run-green/brightness`)).toBe('255');
    expect(read(`${LED}/run-red/brightness`)).toBe('7');
  });

  it('says when the light cannot be driven', () => expect(run(blinkScript()).status).toBe(3));
});

describe('the MQTT server check on the controller', () => {
  const check = (answer: string, broker: Parameters<typeof precheckScript>[1]) => {
    const script = precheckScript(1, broker, 1_700_000_000_000);
    const dir = mkdtempSync(join(tmpdir(), 'wago-broker-check-'));
    try {
      writeFileSync(join(dir, 'openssl'), `#!/bin/sh\necho "$*" > '${dir}/asked'\necho '${answer}'\n`, { mode: 0o755 });
      const part = `set -eu\nPATH='${dir}':'${process.env.PATH}'\nfail() { echo "$1"; exit 1; }\n${script.slice(script.indexOf('ca=$(mktemp)'))}\necho passed`;
      const { stdout } = spawnSync('/bin/sh', ['-s'], { input: part, encoding: 'utf8' });
      return { result: stdout.trim(), asked: readFileSync(join(dir, 'asked'), 'utf8') };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const plain = { host: 'broker.test', port: 1883 };
  const secure = { ...plain, port: 8883, caCert: 'PEM' };

  it.each([
    ['CONNECTED(00000003)', plain, 'passed'],
    ['Temporary failure in name resolution', plain, 'mqtt-unresolvable'],
    ['Connection refused', plain, 'mqtt-unreachable'],
    ['CONNECTED(00000003) Verify return code: 0 (ok)', secure, 'passed'],
    ['CONNECTED(00000003) Verify return code: 19', secure, 'mqtt-certificate'],
  ])('reads %j', (answer, broker, expected) => expect(check(answer, broker).result).toBe(expected));

  it('checks the certificate name at the time of the server', () => {
    expect(check('CONNECTED(00000003)', secure).asked).toContain('-attime 1700000000 -verify_hostname broker.test');
    expect(check('CONNECTED(00000003)', { ...secure, host: '10.0.0.5' }).asked).toContain('-verify_ip 10.0.0.5');
  });
});

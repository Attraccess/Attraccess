/** stage.sh and the setup's installation, run for real against a fake controller root and Docker. */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Cc100HardwareProfile } from '../../shared/hardware-profile';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { WAGO_DOUT } from '../host/hardware-deployment';
import { runtimeRemovalScript } from '../runtime/decommission';
import { installScript, stageScript } from './device-scripts';

const image = 'example.invalid/runtime@sha256:' + 'a'.repeat(64);

describe('runtime staging and installation (isolated FW31 fixture)', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const config = 'etc/attraccess-wago';
  const data = 'var/lib/attraccess-wago';
  const state = 'var/lib/attraccess-wago-switch';
  const rtu = 'cc100-751-9301-fw31-digital-rtu-v1';
  const exists = (path: string) => existsSync(join(fixture.root, path));
  const bundle = () => readFileSync(join(fixture.root, 'bundle.tar'));
  /** Uploads still lying in the journal, each named after the process that receives it. */
  const archives = () =>
    exists(state) ? readdirSync(join(fixture.root, state)).filter((name) => /^bundle\./.test(name)) : [];
  const staging = (reference = image, profile?: Cc100HardwareProfile) =>
    stageScript(
      { image: reference, bytes: bundle().length, digest: createHash('sha256').update(bundle()).digest('hex') },
      { profile, testRoot: fixture.root },
    );
  const stage = (fault = '', input = bundle()) => fixture.run(staging(), fault, input);
  const start = (caPem?: string, profile?: Cc100HardwareProfile) =>
    installScript({ environment: 'NEW=enrollment\n', caPem }, profile, fixture.root);
  const install = (fault = '', caPem?: string) => {
    fixture.file(state + '/image', 'sha256:fixture\n');
    fixture.file('images.json', '["sha256:fixture"]');
    return fixture.run(start(caPem), fault);
  };
  const reset = (fault = '') => fixture.run(runtimeRemovalScript(fixture.root), fault);
  const prior = () => {
    fixture.setContainers([{ id: 'old-id', name: 'attraccess-wago', running: true, restart: 'unless-stopped' }]);
    fixture.file(data + '/credentials.json', 'revoked-old-fixture-credentials');
    fixture.file(config + '/runtime.env', 'OLD=fixture\n');
  };

  beforeEach(() => {
    fixture = fw31ShellFixture();
    fixture.file('bundle/image-reference', image + '\n');
    fixture.file('bundle/image.tar', 'fixture image bytes');
    const files = ['-cf', join(fixture.root, 'bundle.tar'), '-C', join(fixture.root, 'bundle')];
    expect(spawnSync('/usr/bin/tar', [...files, 'image-reference', 'image.tar']).status).toBe(0);
  });
  afterEach(() => fixture.dispose());

  it('stages the exact bundle without configuration or container, then installs it gated', () => {
    prior();
    const received = stage();
    expect({ status: received.status, stderr: received.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read(state + '/image')).toBe('sha256:fixture\n');
    expect(archives()).toEqual([]);
    expect(fixture.containers()).toEqual([expect.objectContaining({ id: 'old-id' })]);
    const started = fixture.run(start('public CA'));
    expect({ status: started.status, stderr: started.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.containers()).toEqual([
      expect.objectContaining({ id: 'new-id', name: 'attraccess-wago', running: true, restart: 'no' }),
    ]);
    expect(fixture.read('docker.log')).toContain('--network host');
    expect(fixture.read('docker.log').match(/^load/gm)).toHaveLength(1);
    expect(fixture.read(config + '/runtime.env')).toBe('NEW=enrollment\n');
    expect(statSync(join(fixture.root, config, 'runtime.env')).mode & 0o777).toBe(0o600);
    expect(fixture.read(config + '/runtime-ca.pem')).toBe('public CA');
    expect(statSync(join(fixture.root, config, 'runtime-ca.pem')).mode & 0o777).toBe(0o444);
    expect(fixture.read('docker.log')).toContain(config + '/runtime-ca.pem:/var/lib/attraccess-wago/mqtt-ca.pem:ro');
    expect(exists(config + '/runtime-enabled')).toBe(true);
    expect(exists(data + '/credentials.json')).toBe(false);
    expect(exists(state)).toBe(false);
    expect(reset().status).toBe(0);
    expect(fixture.containers()).toEqual([]);
    expect(exists(data)).toBe(false);
    expect(exists(config + '/runtime-ca.pem')).toBe(false);
  });

  it('allows a slow firmware image import and still bounds a stalled one', () => {
    // The real FW31 device takes 56 seconds even with the image already cached.
    fixture.file('docker-load-seconds', '90');
    expect(stage().status).toBe(0);
    fixture.file('docker-load-seconds', '1200');
    expect(stage().stderr).toContain('Runtime image load failed');
  });

  it.each(['load', 'inspect-image'])('replaces nothing when %s fails', (fault) => {
    prior();
    expect(stage(fault).status).not.toBe(0);
    expect(fixture.containers()).toEqual([expect.objectContaining({ id: 'old-id', running: true })]);
    expect(fixture.read(data + '/credentials.json')).toBe('revoked-old-fixture-credentials');
  });

  it.each(['truncated', 'corrupt'])('refuses a %s bundle', (fault) => {
    const bytes = fault === 'truncated' ? bundle().subarray(1) : Buffer.from(bundle());
    if (fault === 'corrupt') bytes[bytes.length - 1] ^= 1;
    expect(stage('', bytes).status).not.toBe(0);
    expect(exists(state + '/image')).toBe(false);
    expect(archives()).toEqual([]);
  });

  it('refuses a wrong embedded image reference', () => {
    const other = 'other.invalid/image@sha256:' + 'b'.repeat(64);
    expect(fixture.run(staging(other), '', bundle()).stderr).toContain('image reference mismatch');
    expect(exists(state + '/image')).toBe(false);
  });

  it.each([
    ['751-9301, 751-9401 and 751-9403', { 'dev/serial': 'dev/ttySTM1' }],
    // Two RS-485 ports: WAGO links /dev/serial to the second one and names ttySTM1 the CC100 RS-485 port.
    ['751-9402', { 'dev/serial': 'dev/ttySTM2', 'dev/ttyRUNTIME0': 'dev/ttySTM1' }],
  ])('installs the RTU release with only the CC100 serial device and its existing group (%s)', (_models, links) => {
    fixture.file('dev/ttySTM1', 'isolated character-device stand-in', 0o660);
    chmodSync(join(fixture.root, 'dev/ttySTM1'), 0o660);
    fixture.file('dev/ttySTM2', 'second RS-485 port stand-in', 0o660);
    for (const [link, target] of Object.entries(links))
      symlinkSync(join(fixture.root, target), join(fixture.root, link));
    fixture.file('sys/class/tty/ttySTM1/device/of_node/linux,rs485-enabled-at-boot-time', '');
    fixture.file('etc/group', fixture.read('etc/group') + 'dialout:x:106:\n');
    fixture.file(
      'owners.json',
      JSON.stringify({ ...JSON.parse(fixture.read('owners.json')), '/dev/ttySTM1': '0:106' }),
    );
    // Only the isolated device's character type is synthetic, also in create.sh, which is a shell of its own.
    const characterDevice = `test() {
      if [ "$1" = -c ] && [ "$2" = "$FIXTURE_ROOT/dev/ttySTM1" ]; then command test -f "$2";
      else command test "$@"; fi
    }\n`;
    fixture.file('character-device.sh', characterDevice);
    fixture.file(state + '/image', 'sha256:fixture\n');
    const create = 'sh "$state/create.sh"';
    const script = start(undefined, rtu);
    expect(script).toContain(create);
    const withDevice = `cat "$root/character-device.sh" "$state/create.sh" > "$state/create-here.sh"
sh "$state/create-here.sh"`;
    const result = fixture.run(script.replace(create, withDevice));
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    const [created, ...more] = fixture.read('docker.log').match(/^create .*$/gm) ?? [];
    expect(more).toEqual([]);
    expect(created).toContain(` --group-add 106 --device ${fixture.root}/dev/ttySTM1:/dev/serial:rw `);
    expect(created.match(/--device /g)).toHaveLength(1);
    expect(created.match(/--group-add /g)).toHaveLength(1);
    expect(created).toContain(`--env WAGO_HARDWARE_PROFILE=${rtu} `);
    expect(created).not.toContain('--privileged');
    expect(fixture.containers()).toEqual([expect.objectContaining({ id: 'new-id', running: true })]);
  });

  it('refuses the RTU release before replacing the runtime when its serial device is missing', () => {
    prior();
    const result = fixture.run(staging(image, rtu), '', bundle());
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('serial device');
    expect(fixture.containers()[0].id).toBe('old-id');
  });

  it('refuses to stage or install without usable hardware, a stopped PLC and the boot gate', () => {
    fixture.file('plc', 'running');
    expect(stage().stderr).toContain('codesys-active');
    fixture.file('plc', 'stopped');
    expect(stage('io-permissions').stderr).toContain('uid10001-access-denied');
    rmSync(join(fixture.root, 'etc/rc.d/S99_zz_attraccess_wago'));
    expect(install().stderr).toContain('Controller preparation required');
    rmSync(join(fixture.root, WAGO_DOUT));
    expect(stage().stderr).toContain('missing-register');
  });

  it.each(['remove', 'stop-failed'])('fails the reset on %s instead of leaving a container behind', (fault) => {
    expect(install().status).toBe(0);
    expect(reset(fault).status).not.toBe(0);
    expect(fixture.containers()).toHaveLength(1);
    const again = reset();
    expect({ status: again.status, stderr: again.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.containers()).toEqual([]);
  });

  it.each(['waits for the preparation', 'gives up when a reset takes the controller back'])(
    'receives the bundle next to the preparation and %s',
    async (ending) => {
      const script = stageScript(
        { image, bytes: bundle().length, digest: createHash('sha256').update(bundle()).digest('hex') },
        { testRoot: fixture.root, awaitPreparation: true },
      );
      fixture.file('tmp/stage.sh', script, 0o700);
      const child = spawn('/bin/sh', [join(fixture.root, 'tmp/stage.sh')], {
        env: { PATH: join(fixture.root, 'bin'), FIXTURE_ROOT: fixture.root, TMPDIR: join(fixture.root, 'tmp') },
      });
      child.stdout.resume();
      child.stderr.resume();
      const completion = new Promise<number | null>((resolve) => child.on('close', resolve));
      const received = () => archives().some((name) => statSync(join(fixture.root, state, name)).size);
      try {
        child.stdin.end(bundle());
        for (let attempt = 0; attempt < 500 && !received(); attempt++)
          await new Promise((resolve) => setTimeout(resolve, 20));
        expect(exists(state + '/image')).toBe(false);
        expect(fixture.run('cat "$FIXTURE_ROOT/docker.log" 2>/dev/null || :').stdout).not.toMatch(/^load/m);
        if (ending.startsWith('waits')) {
          // What the preparation leaves for the transfer that runs next to it.
          fixture.file(config + '/install.lock', '');
          fixture.file(config + '/docker-ready', '');
          expect(await completion).toBe(0);
          expect(fixture.read(state + '/image')).toBe('sha256:fixture\n');
        } else {
          expect(reset().status).toBe(0);
          expect(await completion).not.toBe(0);
          expect(exists(config)).toBe(false);
        }
        expect(archives()).toEqual([]);
      } finally {
        if (child.exitCode === null) child.kill('SIGKILL');
        await completion;
      }
    },
    35000,
  );

  it('serializes staging while a stream is still arriving, using real flock', async () => {
    fixture.file(
      'bin/flock',
      `#!${process.env.PYTHON || '/usr/bin/python3'}\nimport fcntl,sys\nflags=fcntl.LOCK_EX|(fcntl.LOCK_NB if '-n' in sys.argv else 0)\ntry: fcntl.flock(int(sys.argv[-1]),flags)\nexcept OSError: sys.exit(1)\n`,
      0o700,
    );
    fixture.file('tmp/stage.sh', staging(), 0o700);
    const child = spawn('/bin/sh', [join(fixture.root, 'tmp/stage.sh')], {
      env: { PATH: join(fixture.root, 'bin'), FIXTURE_ROOT: fixture.root, TMPDIR: join(fixture.root, 'tmp') },
    });
    child.stdout.resume();
    child.stderr.resume();
    const completion = new Promise<number | null>((resolve) => child.on('close', resolve));
    try {
      for (let attempt = 0; attempt < 1500 && !archives().length && child.exitCode === null; attempt++)
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(stage().stderr).toContain('The runtime is being replaced');
      child.stdin.end(bundle());
      expect(await completion).toBe(0);
    } finally {
      child.stdin.destroy();
      if (child.exitCode === null) child.kill('SIGKILL');
      await completion;
    }
  }, 35000);
});

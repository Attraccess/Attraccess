import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import type { Cc100HardwareProfile } from '../../shared/hardware-profile';
import { WAGO_DOUT } from '../host/hardware-deployment';
import { runtimeBundleStreamReceiver, scriptReceiver } from '../ssh/stream-receiver';
import { runtimeBundleAcceptScript } from './install';
import { runtimeBundleDeliveryScript, runtimeBundleStageScript } from './delivery';
import { runtimeRemovalScript } from './decommission';

const image = 'example.invalid/runtime@sha256:' + 'a'.repeat(64);
const token = 'a'.repeat(32);

describe('destructive runtime shell transaction and offline stream fixtures', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const config = 'etc/attraccess-wago';
  const data = 'var/lib/attraccess-wago';
  const tx = 'var/lib/attraccess-wago-install-transaction';
  const rtu = 'cc100-751-9301-fw31-digital-rtu-v1';
  /** The second delivery step on an image the first one staged. */
  const start = (caPem?: string, profile?: Cc100HardwareProfile) =>
    runtimeBundleDeliveryScript(image, 'NEW=enrollment', caPem, token, fixture.root, profile);
  const staged = () => {
    fixture.file(config + '/delivery/token', token + '\n');
    fixture.file(config + '/delivery/phase', 'staged\n');
    fixture.file(config + '/delivery/loaded-image', 'sha256:fixture\n');
  };
  const install = (fault = '', caPem?: string) => {
    staged();
    return fixture.run(start(caPem), fault);
  };
  /** What a new setup attempt does with whatever an earlier one left behind. */
  const reset = (fault = '') => fixture.run(runtimeRemovalScript(fixture.root), fault);
  const prior = () => {
    fixture.setContainers([{ id: 'old-id', name: 'attraccess-wago', running: true, restart: 'unless-stopped' }]);
    fixture.file(data + '/credentials.json', 'revoked-old-fixture-credentials');
    fixture.file(config + '/runtime.env', 'OLD=fixture');
    fixture.file(config + '/runtime-ca.pem', 'old public CA');
  };
  const bundle = () => readFileSync(join(fixture.root, 'bundle.tar'));
  /** The first delivery step: verifies the streamed bundle and loads its image. */
  const stageScript = (reference = image) =>
    runtimeBundleStageScript(
      reference,
      bundle().length,
      createHash('sha256').update(bundle()).digest('hex'),
      token,
      fixture.root,
    );
  const stage = (fault = '', input = bundle()) => fixture.run(stageScript(), fault, input);
  /** What the preparation leaves for the transfer that runs next to it. */
  const dockerReady = () => {
    fixture.file(config + '/install.lock', '');
    fixture.file(config + '/docker-ready', '');
  };
  beforeEach(() => {
    fixture = fw31ShellFixture();
    fixture.file('bundle/image-reference', image + '\n');
    fixture.file('bundle/image.tar', 'fixture image bytes');
    const archive = spawnSync('/usr/bin/tar', [
      '-cf',
      join(fixture.root, 'bundle.tar'),
      '-C',
      join(fixture.root, 'bundle'),
      'image-reference',
      'image.tar',
    ]);
    expect(archive.status).toBe(0);
  });
  afterEach(() => fixture.dispose());
  it('installs a fresh runtime with automatic Docker restarts disabled and gated boot, retaining recovery ownership', () => {
    const r = install();
    expect(r.status).toBe(0);
    expect(fixture.containers()).toEqual([
      expect.objectContaining({ name: 'attraccess-wago', running: true, restart: 'no' }),
    ]);
    expect(fixture.read('docker.log')).toContain('--network host');
    expect(fixture.read(config + '/runtime.env')).toBe('NEW=enrollment');
    expect(statSync(join(fixture.root, config, 'runtime.env')).mode & 0o777).toBe(0o600);
    expect(existsSync(join(fixture.root, config, 'runtime-enabled'))).toBe(true);
    expect(existsSync(join(fixture.root, tx, 'started'))).toBe(true);
  });

  it('discards the old owned container and credentials rather than backing up or restarting them', () => {
    prior();
    expect(install().status).toBe(0);
    expect(fixture.containers().map((c) => c.id)).toEqual(['new-id']);
    expect(existsSync(join(fixture.root, data, 'credentials.json'))).toBe(false);
    expect(reset().status).toBe(0);
    expect(fixture.containers()).toEqual([]);
    expect(existsSync(join(fixture.root, data))).toBe(false);
    expect(existsSync(join(fixture.root, config, 'runtime-enabled'))).toBe(false);
    expect(fixture.read('docker.log')).not.toMatch(/^start old-id/m);
  });

  it('allows a slow firmware image import to complete before starting the runtime', () => {
    // The real FW31 device takes 56 seconds even with the image already cached.
    dockerReady();
    fixture.file('docker-load-seconds', '90');
    expect(stage().status).toBe(0);
    expect(fixture.run(start()).status).toBe(0);
    expect(fixture.containers()).toEqual([
      expect.objectContaining({ name: 'attraccess-wago', running: true, restart: 'no' }),
    ]);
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
      JSON.stringify({
        ...JSON.parse(fixture.read('owners.json')),
        '/dev/ttySTM1': '0:106',
      }),
    );
    // Exercise the generated shell; only the isolated device's character type is synthetic.
    const characterDevice = `test() {
      if [ "$1" = -c ] && [ "$2" = "$FIXTURE_ROOT/dev/ttySTM1" ]; then command test -f "$2";
      else command test "$@"; fi
    }\n`;
    staged();
    const result = fixture.run(characterDevice + start(undefined, rtu));
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read('docker.log')).toContain(`--device ${fixture.root}/dev/ttySTM1:/dev/serial:rw`);
    expect(fixture.read('docker.log')).toContain('--group-add 106');
    expect(fixture.read('docker.log')).toContain('WAGO_HARDWARE_PROFILE=cc100-751-9301-fw31-digital-rtu-v1');
    expect(fixture.read('docker.log')).not.toContain('--privileged');
  });

  it('rejects an RTU release before replacing the current runtime when its serial device is missing', () => {
    prior();
    staged();
    const result = fixture.run(start(undefined, rtu));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('serial device');
    expect(fixture.containers()[0].id).toBe('old-id');
    expect(existsSync(join(fixture.root, tx))).toBe(false);
  });

  it('still bounds a stalled image import', () => {
    dockerReady();
    fixture.file('docker-load-seconds', '1200');
    const result = stage();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Runtime image load failed or exceeded 300 seconds');
    expect(fixture.run(start()).stderr).toContain('No runtime delivery of this setup');
  });

  it.each(['load', 'inspect-image'])('neither stages nor replaces anything when %s fails', (fault) => {
    prior();
    fixture.file(config + '/runtime-enabled', '');
    expect(stage(fault).status).not.toBe(0);
    expect(fixture.run(start()).status).not.toBe(0);
    expect(fixture.containers()).toEqual([expect.objectContaining({ id: 'old-id', running: true })]);
    expect(existsSync(join(fixture.root, config, 'runtime-enabled'))).toBe(true);
    expect(fixture.read(data + '/credentials.json')).toBe('revoked-old-fixture-credentials');
    expect(existsSync(join(fixture.root, tx))).toBe(false);
  });

  it.each(['start', 'supervisor-launch-failed'])('contains %s failures without restoring old workloads', (fault) => {
    prior();
    expect(install(fault).status).not.toBe(0);
    expect(fixture.containers()).toEqual([]);
    expect(existsSync(join(fixture.root, config, 'runtime-enabled'))).toBe(false);
    expect(existsSync(join(fixture.root, data))).toBe(false);
    expect(existsSync(join(fixture.root, tx))).toBe(false);
  });

  it('retains interrupted execution until the reset and never restarts the predecessor', () => {
    prior();
    expect(install('kill').signal).toBe('SIGKILL');
    expect(existsSync(join(fixture.root, tx, 'old-id'))).toBe(true);
    expect(reset().status).toBe(0);
    expect(fixture.containers()).toEqual([]);
    expect(existsSync(join(fixture.root, tx))).toBe(false);
    expect(reset().status).toBe(0);
  });

  it.each(['remove', 'stop-failed'])('fails the reset on %s instead of leaving a container behind', (fault) => {
    expect(install().status).toBe(0);
    expect(reset(fault).status).not.toBe(0);
    expect(fixture.containers()).toHaveLength(1);
    expect(reset().status).toBe(0);
    expect(fixture.containers()).toEqual([]);
  });

  it('retains a destructive transaction if its predecessor cannot be contained', () => {
    prior();
    expect(install('update-failed').status).not.toBe(0);
    expect(fixture.containers()[0].running).toBe(true);
    expect(existsSync(join(fixture.root, tx, 'recovering'))).toBe(true);
    expect(reset().status).toBe(0);
    expect(fixture.containers()).toEqual([]);
  });

  it('fails before discarding a predecessor if firmware, hardware or the boot gate is unavailable', () => {
    prior();
    expect(install('io-permissions').stderr).toContain('uid10001-access-denied');
    rmSync(join(fixture.root, WAGO_DOUT));
    expect(install().stderr).toContain('missing-register');
    expect(fixture.containers()[0].running).toBe(true);
    expect(existsSync(join(fixture.root, tx))).toBe(false);
  });

  it('requires controller preparation and rejects a newly active PLC', () => {
    fixture.file('plc', 'running');
    expect(install().stderr).toContain('codesys-active');
    fixture.file('plc', 'stopped');
    rmSync(join(fixture.root, 'etc/rc.d/S99_zz_attraccess_wago'));
    expect(install().stderr).toContain('Controller preparation required');
  });

  it('refuses other output containers and query failures, never inferring absence', () => {
    fixture.setContainers([{ id: 'other', name: 'other', running: false, mounts: [join(fixture.root, 'sys')] }]);
    expect(install().stderr).toContain('output-container-conflict');
    expect(install('docker-list-failed').status).not.toBe(0);
    expect(install('docker-info-failed').status).not.toBe(0);
  });

  it('protects the fixed CA outside writable state and discards it on failed enrollment', () => {
    prior();
    expect(install('', 'new public CA').status).toBe(0);
    expect(fixture.read(config + '/runtime-ca.pem')).toBe('new public CA');
    expect(statSync(join(fixture.root, config)).mode & 0o777).toBe(0o700);
    expect(statSync(join(fixture.root, config, 'runtime-ca.pem')).mode & 0o777).toBe(0o444);
    expect(fixture.read('docker.log')).toContain(config + '/runtime-ca.pem:/var/lib/attraccess-wago/mqtt-ca.pem:ro');
    expect(reset().status).toBe(0);
    expect(existsSync(join(fixture.root, config, 'runtime-ca.pem'))).toBe(false);
  });

  it('retains an unfinished transaction when its runtime is stopped', () => {
    expect(install().status).toBe(0);
    fixture.setContainers(fixture.containers().map((container) => ({ ...container, running: false })));
    const result = fixture.run(runtimeBundleAcceptScript(fixture.root));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Runtime is not running');
    expect(existsSync(join(fixture.root, tx, 'started'))).toBe(true);
    expect(existsSync(join(fixture.root, tx, 'accepting'))).toBe(false);
  });

  it('waits for the active supervisor gate before accepting a healthy installation', () => {
    expect(install().status).toBe(0);
    const result = fixture.run(runtimeBundleAcceptScript(fixture.root), 'supervisor-lock-held');
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(existsSync(join(fixture.root, tx))).toBe(false);
  });

  it('accepts explicitly, preserves active trust and supports a new destructive enrollment', () => {
    expect(install('', 'public CA').status).toBe(0);
    expect(fixture.run(runtimeBundleAcceptScript(fixture.root)).status).toBe(0);
    expect(existsSync(join(fixture.root, tx))).toBe(false);
    expect(fixture.read(config + '/runtime-ca.pem')).toBe('public CA');
    expect(install().status).toBe(0);
    expect(fixture.containers()).toHaveLength(1);
  });

  it('streams the exact authenticated bundle with token ownership and private staged credentials', () => {
    dockerReady();
    const received = stage();
    expect({ status: received.status, stderr: received.stderr }).toEqual({ status: 0, stderr: '' });
    // Staging loads the image but writes no configuration and starts nothing: no enrollment is needed yet.
    expect(fixture.read(config + '/delivery/phase')).toBe('staged\n');
    expect(fixture.read(config + '/delivery/loaded-image')).toContain('sha256:');
    expect(existsSync(join(fixture.root, 'tmp/attraccess-wago-runtime.tar'))).toBe(false);
    expect(existsSync(join(fixture.root, config, 'runtime.env'))).toBe(false);
    expect(fixture.containers()).toEqual([]);
    const foreign = runtimeBundleDeliveryScript(image, 'NEW=enrollment', undefined, 'b'.repeat(32), fixture.root);
    expect(fixture.run(foreign).stderr).toContain('No runtime delivery of this setup');
    const started = fixture.run(start('public CA'));
    expect({ status: started.status, stderr: started.stderr }).toEqual({ status: 0, stderr: '' });
    expect(existsSync(join(fixture.root, config, 'delivery'))).toBe(false);
    expect(fixture.read(config + '/runtime.env')).toBe('NEW=enrollment');
    expect(fixture.read('docker.log').match(/^load$/gm)).toHaveLength(1);
    expect(fixture.read(config + '/runtime-ca.pem')).toBe('public CA');
  });

  it.each(['truncated', 'corrupt'])('does not install a %s offline bundle', (fault) => {
    const bytes = fault === 'truncated' ? bundle().subarray(1) : Buffer.from(bundle());
    if (fault === 'corrupt') bytes[bytes.length - 1] ^= 1;
    dockerReady();
    expect(stage('', bytes).status).not.toBe(0);
    expect(fixture.run(start()).status).not.toBe(0);
    expect(fixture.containers()).toEqual([]);
    expect(reset().status).toBe(0);
  });

  it('rejects a wrong embedded image reference', () => {
    const other = 'other.invalid/image@sha256:' + 'b'.repeat(64);
    dockerReady();
    expect(fixture.run(stageScript(other), '', bundle()).stderr).toContain('image reference mismatch');
    expect(existsSync(join(fixture.root, config, 'delivery'))).toBe(false);
    expect(existsSync(join(fixture.root, 'tmp/attraccess-wago-runtime.tar'))).toBe(false);
  });

  it('never publishes an image whose load failed', () => {
    dockerReady();
    rmSync(join(fixture.root, 'bin/mkfifo'));
    fixture.file('bin/mkfifo', '#!/bin/sh\nexit 1\n', 0o700);
    expect(stage().status).not.toBe(0);
    expect(existsSync(join(fixture.root, config, 'delivery'))).toBe(false);
    expect(fixture.run(start()).stderr).toContain('No runtime delivery of this setup');
  });

  it.each(['waits for the preparation', 'gives up when a reset takes the controller back'])(
    'receives the bundle next to the preparation and %s',
    async (ending) => {
      fixture.file('tmp/delivery.sh', stageScript(), 0o700);
      const child = spawn('/bin/sh', [join(fixture.root, 'tmp/delivery.sh')], {
        env: { PATH: join(fixture.root, 'bin'), FIXTURE_ROOT: fixture.root, TMPDIR: join(fixture.root, 'tmp') },
      });
      child.stdout.resume();
      child.stderr.resume();
      const completion = new Promise<number | null>((resolve) => child.on('close', resolve));
      const archive = join(fixture.root, 'tmp/attraccess-wago-runtime.tar');
      try {
        child.stdin.end(bundle());
        for (let attempt = 0; attempt < 500 && !(existsSync(archive) && statSync(archive).size); attempt++)
          await new Promise((resolve) => setTimeout(resolve, 20));
        expect(existsSync(join(fixture.root, config, 'delivery'))).toBe(false);
        expect(fixture.run('cat "$FIXTURE_ROOT/docker.log" 2>/dev/null || :').stdout).not.toMatch(/^load/m);
        if (ending.startsWith('waits')) {
          dockerReady();
          expect(await completion).toBe(0);
          expect(fixture.read(config + '/delivery/phase')).toBe('staged\n');
        } else {
          expect(reset().status).toBe(0);
          expect(await completion).not.toBe(0);
          expect(existsSync(join(fixture.root, config))).toBe(false);
        }
        expect(existsSync(archive)).toBe(false);
      } finally {
        if (child.exitCode === null) child.kill('SIGKILL');
        await completion;
      }
    },
    35000,
  );

  it('receiver rejects invalid script encoding and cleans its private directory', () => {
    const r = fixture.run(runtimeBundleStreamReceiver, '', Buffer.from('not-base64!\n'));
    expect(r.status).not.toBe(0);
    expect(fixture.containers()).toEqual([]);
  });

  it('receiver runs a script only when all of it arrived', () => {
    const script = 'echo "ran: $(cat)"\nexit 7\n';
    const sent = Buffer.from(`${Buffer.from(script).toString('base64')}\n`);
    const complete = fixture.run(scriptReceiver(script.length), '', sent);
    expect({ status: complete.status, stdout: complete.stdout }).toEqual({ status: 7, stdout: 'ran: \n' });
    // The first line alone is valid base64 and a valid script.
    const cut = fixture.run(scriptReceiver(script.length), '', sent.subarray(0, 24));
    expect(cut.status).not.toBe(0);
    expect(cut.stdout).toBe('');
  });

  it('waits for an active runtime monitor before cleaning up its retained installation', async () => {
    expect(install().status).toBe(0);
    fixture.file(
      'bin/flock',
      `#!${process.env.PYTHON || '/usr/bin/python3'}\nimport fcntl,sys,os\nopen(os.environ['FIXTURE_ROOT']+'/recovery-lock-attempt','w').close()\nflags=fcntl.LOCK_EX|(fcntl.LOCK_NB if '-n' in sys.argv else 0)\ntry: fcntl.flock(int(sys.argv[-1]),flags)\nexcept OSError: sys.exit(1)\n`,
      0o700,
    );
    const holder = spawn(process.env.PYTHON || '/usr/bin/python3', [
      '-c',
      'import fcntl,sys,time,os; f=open(sys.argv[1],"r+"); fcntl.flock(f,fcntl.LOCK_EX); print("locked",flush=True)\nwhile not os.path.exists(sys.argv[2]): time.sleep(0.01)\ntime.sleep(0.5)',
      join(fixture.root, config, 'install.lock'),
      join(fixture.root, 'recovery-lock-attempt'),
    ]);
    const completion = new Promise<void>((resolve) => holder.on('close', () => resolve()));
    try {
      await new Promise<void>((resolve, reject) => {
        holder.stdout.once('data', () => resolve());
        holder.once('error', reject);
      });
      const result = reset();
      expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
      expect(fixture.containers()).toEqual([]);
      expect(existsSync(join(fixture.root, tx))).toBe(false);
      expect(existsSync(join(fixture.root, config))).toBe(false);
    } finally {
      if (holder.exitCode === null) holder.kill();
      await completion;
    }
  }, 30000);
});

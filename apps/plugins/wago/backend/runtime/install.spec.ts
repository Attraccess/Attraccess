import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { WAGO_DOUT } from '../host/hardware-deployment';
import {
  LOW_STORAGE_FALLBACK_MARKER,
  runtimeBundleAcceptScript,
  installScript,
  runtimeBundleStreamReceiver,
} from './install';
import { runtimeBundleDeliveryScript, runtimeBundleStageScript } from './delivery';
import { runtimeRemovalScript } from './decommission';

const image = 'example.invalid/runtime@sha256:' + 'a'.repeat(64);
const token = 'a'.repeat(32);

describe('destructive runtime shell transaction and offline stream fixtures', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const config = 'etc/attraccess-wago';
  const data = 'var/lib/attraccess-wago';
  const tx = 'var/lib/attraccess-wago-install-transaction';
  const install = (fault = '') => fixture.run(installScript(image, fixture.root), fault);
  /** What a new setup attempt does with whatever an earlier one left behind. */
  const reset = (fault = '') => fixture.run(runtimeRemovalScript(fixture.root), fault);
  const prior = () => {
    fixture.setContainers([{ id: 'old-id', name: 'attraccess-wago', running: true, restart: 'unless-stopped' }]);
    fixture.file(data + '/credentials.json', 'revoked-old-fixture-credentials');
    fixture.file(config + '/runtime.env', 'OLD=fixture');
    fixture.file(config + '/runtime-ca.pem', 'old public CA');
  };
  /** The two delivery steps: stage the streamed bundle, then start it with the enrollment issued afterwards. */
  const delivery = () => {
    const bundle = readFileSync(join(fixture.root, 'tmp/attraccess-wago-runtime.tar'));
    return {
      bundle,
      stage: runtimeBundleStageScript(
        image,
        bundle.length,
        createHash('sha256').update(bundle).digest('hex'),
        token,
        fixture.root,
      ),
      start: runtimeBundleDeliveryScript(image, 'NEW=enrollment', 'public CA', token, fixture.root),
    };
  };
  const order = (first: string, second: string) => {
    const log = fixture.read('docker.log').split('\n');
    const a = log.findIndex((line) => line.startsWith(first));
    const b = log.findIndex((line) => line.startsWith(second));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThan(a);
  };
  beforeEach(() => {
    fixture = fw31ShellFixture();
    fixture.file(config + '/runtime.env.next', 'NEW=enrollment');
    fixture.file('bundle/image-reference', image + '\n');
    fixture.file('bundle/image.tar', 'fixture image bytes');
    const archive = spawnSync('/usr/bin/tar', [
      '-cf',
      join(fixture.root, 'tmp/attraccess-wago-runtime.tar'),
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
    expect(existsSync(join(fixture.root, tx, 'data.previous'))).toBe(false);
    expect(existsSync(join(fixture.root, config, 'runtime.env.previous'))).toBe(false);
    expect(reset().status).toBe(0);
    expect(fixture.containers()).toEqual([]);
    expect(existsSync(join(fixture.root, data))).toBe(false);
    expect(existsSync(join(fixture.root, config, 'runtime-enabled'))).toBe(false);
    expect(fixture.read('docker.log')).not.toMatch(/^start old-id/m);
  });

  it('allows a slow firmware image import to complete before starting the runtime', () => {
    // The real FW31 device takes 56 seconds even with the image already cached.
    fixture.file('docker-load-seconds', '90');
    expect(install().status).toBe(0);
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
    const result = fixture.run(
      characterDevice + installScript(image, fixture.root, false, 'cc100-751-9301-fw31-digital-rtu-v1'),
    );
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read('docker.log')).toContain(`--device ${fixture.root}/dev/ttySTM1:/dev/serial:rw`);
    expect(fixture.read('docker.log')).toContain('--group-add 106');
    expect(fixture.read('docker.log')).toContain('WAGO_HARDWARE_PROFILE=cc100-751-9301-fw31-digital-rtu-v1');
    expect(fixture.read('docker.log')).not.toContain('--privileged');
  });

  it('rejects an RTU release before replacing the current runtime when its serial device is missing', () => {
    prior();
    const result = fixture.run(installScript(image, fixture.root, false, 'cc100-751-9301-fw31-digital-rtu-v1'));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('serial device');
    expect(fixture.containers()[0].id).toBe('old-id');
    expect(existsSync(join(fixture.root, tx))).toBe(false);
  });

  it('still bounds a stalled image import, leaving the previous runtime running', () => {
    prior();
    fixture.file('docker-load-seconds', '1200');
    const result = install();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Runtime image load failed or exceeded 300 seconds');
    // The import fails before anything was replaced.
    expect(fixture.containers()).toEqual([expect.objectContaining({ id: 'old-id', running: true })]);
    expect(fixture.read(data + '/credentials.json')).toBe('revoked-old-fixture-credentials');
  });

  it('loads the new image while the previous runtime still runs', () => {
    prior();
    const result = install();
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(LOW_STORAGE_FALLBACK_MARKER);
    order('load ', 'stop ');
  });

  it('replaces the previous runtime first, and says so, when Docker cannot hold both images', () => {
    prior();
    const result = install('storage');
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('Low Docker storage');
    expect(result.stdout).toContain(LOW_STORAGE_FALLBACK_MARKER);
    order('stop ', 'load ');
    expect(fixture.containers().map((c) => c.id)).toEqual(['new-id']);
  });

  it.each(['load', 'inspect-image'])('keeps the previous runtime running when %s fails', (fault) => {
    prior();
    fixture.file(config + '/runtime-enabled', '');
    expect(install(fault).status).not.toBe(0);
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
    expect(existsSync(join(fixture.root, tx, 'new-container'))).toBe(true);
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
    fixture.file(config + '/runtime-ca.pem.next', 'new public CA');
    expect(install().status).toBe(0);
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
    fixture.file(config + '/runtime-ca.pem.next', 'public CA');
    expect(install().status).toBe(0);
    expect(fixture.run(runtimeBundleAcceptScript(fixture.root)).status).toBe(0);
    expect(existsSync(join(fixture.root, tx))).toBe(false);
    expect(fixture.read(config + '/runtime-ca.pem')).toBe('public CA');
    fixture.file(config + '/runtime.env.next', 'NEW=second');
    expect(install().status).toBe(0);
    expect(fixture.containers()).toHaveLength(1);
  });

  it('streams the exact authenticated bundle with token ownership and private staged credentials', () => {
    rmSync(join(fixture.root, config, 'runtime.env.next'));
    fixture.file(config + '/docker-provision/token', token);
    fixture.file(config + '/docker-provision/mode', 'destructive');
    fixture.file(config + '/docker-provision/started', '');
    const { bundle, stage, start } = delivery();
    const staged = fixture.run(stage, '', bundle);
    expect({ status: staged.status, stderr: staged.stderr }).toEqual({ status: 0, stderr: '' });
    // Staging loads the image but writes no configuration and starts nothing: no enrollment is needed yet.
    expect(fixture.read(config + '/delivery/phase')).toBe('staged\n');
    expect(fixture.read(config + '/delivery/loaded-image')).toContain('sha256:');
    expect(existsSync(join(fixture.root, config, 'runtime.env.next'))).toBe(false);
    expect(fixture.containers()).toEqual([]);
    const started = fixture.run(start);
    expect({ status: started.status, stderr: started.stderr }).toEqual({ status: 0, stderr: '' });
    expect(existsSync(join(fixture.root, config, 'delivery'))).toBe(false);
    expect(fixture.read(config + '/runtime.env')).toBe('NEW=enrollment');
    expect(fixture.read('docker.log').match(/^load /gm)).toHaveLength(1);
    expect(fixture.read(tx + '/token')).toBe(token + '\n');
    expect(fixture.read(config + '/runtime-ca.pem')).toBe('public CA');
  });

  it.each(['truncated', 'corrupt'])('does not install a %s offline bundle', (fault) => {
    rmSync(join(fixture.root, config, 'runtime.env.next'));
    const { bundle, stage, start } = delivery();
    const bytes = fault === 'truncated' ? bundle.subarray(1) : Buffer.from(bundle);
    if (fault === 'corrupt') bytes[bytes.length - 1] ^= 1;
    expect(fixture.run(stage, '', bytes).status).not.toBe(0);
    expect(fixture.run(start).status).not.toBe(0);
    expect(fixture.containers()).toEqual([]);
    expect(reset().status).toBe(0);
  });

  it('rejects a wrong embedded image reference before discarding existing state', () => {
    prior();
    expect(fixture.run(installScript('other.invalid/image@sha256:' + 'b'.repeat(64), fixture.root)).stderr).toContain(
      'image reference mismatch',
    );
    expect(fixture.containers()[0].id).toBe('old-id');
    expect(fixture.read(data + '/credentials.json')).toBe('revoked-old-fixture-credentials');
  });

  it('serializes delivery while a stream is still receiving bytes using real flock', async () => {
    rmSync(join(fixture.root, config, 'runtime.env.next'));
    fixture.file(
      'bin/flock',
      `#!${process.env.PYTHON || '/usr/bin/python3'}\nimport fcntl,sys\nflags=fcntl.LOCK_EX|(fcntl.LOCK_NB if '-n' in sys.argv else 0)\ntry: fcntl.flock(int(sys.argv[-1]),flags)\nexcept OSError: sys.exit(1)\n`,
      0o700,
    );
    const { bundle, stage } = delivery();
    const deliveryScript = 'tmp/delivery.sh';
    fixture.file(deliveryScript, stage, 0o700);
    const child = spawn('/bin/sh', [join(fixture.root, deliveryScript)], {
      env: {
        PATH: join(fixture.root, 'bin'),
        FIXTURE_ROOT: fixture.root,
        TMPDIR: join(fixture.root, 'tmp'),
      },
    });
    child.stdout.resume();
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const completion = new Promise<number | null>((resolve) => child.on('close', resolve));
    try {
      for (
        let attempt = 0;
        attempt < 1500 && !existsSync(join(fixture.root, config, 'delivery/token')) && child.exitCode === null;
        attempt++
      )
        await new Promise((resolve) => setTimeout(resolve, 20));
      if (!existsSync(join(fixture.root, config, 'delivery/token')))
        throw new Error(`Delivery did not reach the locked receiving phase: ${stderr}`);
      // Simulate the deadline while the real upload still owns its flock.
      expect(reset('lock-wait-expired').stderr).toContain('lock');
      child.stdin.end(bundle);
      expect(await completion).toBe(0);
    } finally {
      child.stdin.destroy();
      if (child.exitCode === null) child.kill('SIGKILL');
      await completion;
    }
  }, 35000);

  it('receiver rejects invalid script encoding and cleans its private directory', () => {
    const r = fixture.run(runtimeBundleStreamReceiver, '', Buffer.from('not-base64!\n'));
    expect(r.status).not.toBe(0);
    expect(fixture.containers()).toEqual([]);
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
      expect(existsSync(join(fixture.root, config, 'install.lock'))).toBe(true);
    } finally {
      if (holder.exitCode === null) holder.kill();
      await completion;
    }
  }, 30000);
});

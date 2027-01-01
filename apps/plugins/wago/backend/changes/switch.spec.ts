/** The switch a controller runs on its own (switch.sh), run for real against a fake controller root and Docker. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import {
  launchSwitchScript,
  parseSwitchStatus,
  prepareSwitchScript,
  stageScript,
  switchStatusScript,
  type ConnectionSettings,
} from './device-scripts';

const image = 'example.invalid/runtime@sha256:' + 'a'.repeat(64);
const token = 'c'.repeat(32);
const oldEnvironment = 'KEEP=1\nWAGO_MQTT_URL=mqtt://old:1883\nWAGO_MQTT_PASSWORD=old\n';

// Every script runs for real, many processes each.
jest.setTimeout(180_000);

// A power cut as far as the switch can tell: its process is gone right after it created the new container.
const cutPower = `#!/bin/sh
if test "$FAULT" = busy-once && test "$3" = start && test ! -f "$FIXTURE_ROOT/busy"; then : > "$FIXTURE_ROOT/busy"; exit 1; fi
"$FIXTURE_ROOT/bin/docker-shim" "$@" || exit "$?"
test "$FAULT" = power-cut && test "$3" = create || exit 0
pid=$PPID
while test "$pid" -gt 1; do
  case "$(tr '\\0' ' ' < "/proc/$pid/cmdline")" in *'switch.sh run'*) kill -9 "$pid"; break ;; esac
  pid=$(awk '/^PPid:/ { print $2 }' "/proc/$pid/status")
done
exit 1
`;

describe('runtime switch with automatic way back (isolated FW31 fixture)', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const config = 'etc/attraccess-wago';
  const data = 'var/lib/attraccess-wago';
  const state = 'var/lib/attraccess-wago-switch';
  const bootHook = 'etc/rc.d/S99_zy_attraccess_wago_switch';
  const exists = (path: string) => existsSync(join(fixture.root, path));
  const succeeds = (script: string, fault = '', input?: Buffer) => {
    const result = fixture.run(`export WAGO_SWITCH_WAIT=4 WAGO_SWITCH_RETRY=0\n${script}`, fault, input);
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    return result.stdout;
  };
  const status = () => parseSwitchStatus(succeeds(switchStatusScript(fixture.root)));
  const prepare = () =>
    succeeds(prepareSwitchScript(token, { profile: 'cc100-751-9301-fw31-digital-v1', testRoot: fixture.root }));
  const stage = () => {
    const bundle = readFileSync(join(fixture.root, 'bundle.tar'));
    const digest = createHash('sha256').update(bundle).digest('hex');
    succeeds(stageScript({ image, bytes: bundle.length, digest }, { testRoot: fixture.root }), '', bundle);
  };
  const launch = (fault = '', connection?: ConnectionSettings) =>
    succeeds(launchSwitchScript(token, connection, fixture.root), fault);
  const finished = async () => {
    for (let attempt = 0; attempt < 3000 && !exists(state + '/result'); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    return fixture.read(state + '/result').trim();
  };
  const container = () => fixture.containers().map(({ id, name, running }) => ({ id, name, running }));

  beforeEach(() => {
    fixture = fw31ShellFixture();
    fixture.file('bundle/image-reference', image + '\n');
    fixture.file('bundle/image.tar', 'fixture image bytes');
    const files = ['-cf', join(fixture.root, 'bundle.tar'), '-C', join(fixture.root, 'bundle')];
    const tar = spawnSync('tar', [...files, 'image-reference', 'image.tar']);
    expect(tar.status).toBe(0);
    fixture.setContainers([
      { id: 'old-id', name: 'attraccess-wago', running: true, restart: 'no', imageId: 'sha256:old' },
    ]);
    fixture.file(config + '/runtime.env', oldEnvironment);
    fixture.file(data + '/state.json', 'old state');
    // The switch runs detached and waits in real time; the fixture's stand-ins for both only serve the supervisor.
    fixture.file('bin/nohup-supervisor', fixture.read('bin/nohup'), 0o700);
    fixture.file(
      'bin/nohup',
      '#!/bin/sh\ncase "$*" in *switch.sh*) shift; exec /bin/sh "$@" ;; esac\nexec "$FIXTURE_ROOT/bin/nohup-supervisor" "$@"\n',
      0o700,
    );
    fixture.file('bin/sleep', '#!/bin/sh\nexec /bin/sleep "$@"\n', 0o700);
    fixture.file('bin/docker-shim', fixture.read('bin/docker'), 0o700);
    fixture.file('bin/docker', cutPower, 0o700);
    // The switch lock says whether somebody is still working on a switch, so it has to be a real one.
    fixture.file(
      'bin/flock',
      `#!${process.env.PYTHON || '/usr/bin/python3'}\nimport fcntl,sys\nflags=fcntl.LOCK_EX|(fcntl.LOCK_NB if '-n' in sys.argv else 0)\ntry: fcntl.flock(int(sys.argv[-1]),flags)\nexcept OSError: sys.exit(1)\n`,
      0o700,
    );
  });
  afterEach(() => fixture.dispose());

  it('replaces the runtime and keeps nothing of the old version once the new one reports in', async () => {
    prepare();
    stage();
    launch();
    expect(await finished()).toBe('done');
    expect(container()).toEqual([{ id: 'new-id', name: 'attraccess-wago', running: true }]);
    expect(fixture.read('docker.log')).toContain('image rm sha256:old');
    expect(fixture.read(config + '/runtime.env')).toBe(oldEnvironment);
    expect(exists(config + '/runtime-enabled')).toBe(true);
    expect(exists(bootHook)).toBe(false);
    expect(exists(state + '/previous')).toBe(false);
    expect(status()).toEqual({ state: 'done', token });
  });

  it.each([
    ['start', 'start-failed'],
    ['silent', 'not-reported'],
  ])('goes back by itself when the new runtime fails (%s)', async (fault, reason) => {
    prepare();
    stage();
    launch(fault);
    expect(await finished()).toBe(`restored ${reason}`);
    expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago', running: true }]);
    expect(fixture.read(data + '/state.json')).toBe('old state');
    expect(fixture.read(config + '/runtime.env')).toBe(oldEnvironment);
    expect(exists(config + '/runtime-enabled')).toBe(true);
    expect(exists(bootHook)).toBe(false);
    expect(status()).toEqual({ state: 'restored', reason, token });
  });

  it('starts the runtime again when the supervisor of the other version still holds the controller', async () => {
    prepare();
    stage();
    // The boot hook fails once, as it does while another supervisor's check holds the controller lock.
    launch('busy-once');
    expect(await finished()).toBe('done');
    expect(exists('busy')).toBe(true);
  });

  const connection: ConnectionSettings = {
    environment: ['WAGO_MQTT_URL=mqtts://new:8883', 'WAGO_MQTT_PASSWORD=new'],
    caPem: 'new CA',
  };

  it('creates the running image again with only the connection lines replaced', async () => {
    prepare();
    launch('', connection);
    expect(await finished()).toBe('done');
    expect(fixture.containers()[0]).toMatchObject({ id: 'new-id', imageId: 'sha256:old', running: true });
    expect(fixture.read(config + '/runtime.env')).toBe(
      'KEEP=1\nWAGO_MQTT_URL=mqtts://new:8883\nWAGO_MQTT_PASSWORD=new\n',
    );
    expect(fixture.read(config + '/runtime-ca.pem')).toBe('new CA');
    // The image both containers run must stay.
    expect(fixture.read('docker.log')).not.toContain('image rm');
  });

  it('returns to the old connection when the new one is not reported', async () => {
    prepare();
    launch('silent', connection);
    expect(await finished()).toBe('restored not-reported');
    expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago', running: true }]);
    expect(fixture.read(config + '/runtime.env')).toBe(oldEnvironment);
    expect(exists(config + '/runtime-ca.pem')).toBe(false);
  });

  it('creates the old runtime again when the old password no longer works', async () => {
    fixture.file('images.json', '["sha256:old","sha256:fixture"]');
    prepare();
    launch('silent', { ...connection, override: ['WAGO_MQTT_PASSWORD=renewed'] });
    expect(await finished()).toBe('restored not-reported');
    expect(fixture.containers()).toEqual([
      expect.objectContaining({ id: 'new-id', name: 'attraccess-wago', imageId: 'sha256:old', running: true }),
    ]);
    expect(fixture.read(config + '/runtime.env')).toBe(
      'KEEP=1\nWAGO_MQTT_URL=mqtt://old:1883\nWAGO_MQTT_PASSWORD=renewed\n',
    );
  });

  it('restores after a power cut in the middle of the switch, from the boot hook', async () => {
    prepare();
    stage();
    launch('power-cut');
    for (let attempt = 0; attempt < 600 && !/^create /m.test(fixture.read('docker.log')); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    expect(exists(state + '/result')).toBe(false);
    // The hook does nothing while the switch is still alive; a real boot finds no process at all.
    for (let attempt = 0; attempt < 60 && exists(bootHook); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      succeeds(`test ! -x "$FIXTURE_ROOT/${bootHook}" || "$FIXTURE_ROOT/${bootHook}" start`);
    }
    expect(await finished()).toBe('restored interrupted');
    expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago', running: true }]);
    expect(fixture.read(data + '/state.json')).toBe('old state');
    expect(exists(bootHook)).toBe(false);
  });

  it('records a switch that was never launched as interrupted and leaves the runtime alone', async () => {
    prepare();
    expect(status()).toEqual({ state: 'running', token });
    expect(await finished()).toBe('restored interrupted');
    expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago', running: true }]);
    expect(fixture.read(config + '/runtime.env')).toBe(oldEnvironment);
  });

  it('is idle without a journal', () => {
    expect(status()).toEqual({ state: 'idle' });
  });
});

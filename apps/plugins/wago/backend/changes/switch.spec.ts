/** The switch a controller runs on its own (switch.sh), run for real against a fake controller root and Docker. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

/**
 * Docker of the fixture, with what these tests need on top of its own faults:
 * - `cut:<command>` is a power cut right after that Docker command, as far as the switch can tell: its process is gone.
 * - `fail:<command>` makes that Docker command fail every time.
 * - `dead` lets no container start, `busy-once` only the first try.
 * A new runtime changes its data as soon as it runs, so a restored one shows whether it got its own data back.
 */
const docker = `#!/bin/sh
command=$3
test "$FAULT" != "fail:$command" || exit 1
if test "$command" = start; then
  test "$FAULT" != dead || exit 1
  if test "$FAULT" = busy-once && test ! -f "$FIXTURE_ROOT/busy"; then : > "$FIXTURE_ROOT/busy"; exit 1; fi
fi
"$FIXTURE_ROOT/bin/docker-shim" "$@" || exit "$?"
if test "$command" = start && grep -q '"new-id"' "$FIXTURE_ROOT/containers.json"; then
  printf 'new state' > "$FIXTURE_ROOT/var/lib/attraccess-wago/state.json"
fi
test "$FAULT" = "cut:$command" || exit 0
pid=$PPID
while test "$pid" -gt 1; do
  case "$(tr '\\0' ' ' < "/proc/$pid/cmdline")" in *'switch.sh run'* | *'switch.sh recover'*) kill -9 "$pid"; break ;; esac
  pid=$(awk '/^PPid:/ { print $2 }' "/proc/$pid/status")
done
exit 1
`;

/** Stands in for the long checks of the real boot hook where only the switch matters. */
const quickHook = (version: string) => `#!/bin/sh
# ${version}
exec docker --host unix:///var/run/docker.sock start attraccess-wago
`;

describe('runtime switch with automatic way back (isolated FW31 fixture)', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const config = 'etc/attraccess-wago';
  const data = 'var/lib/attraccess-wago';
  const state = 'var/lib/attraccess-wago-switch';
  const hook = 'etc/rc.d/S99_zz_attraccess_wago';
  const bootHook = 'etc/rc.d/S99_zy_attraccess_wago_switch';
  const exists = (path: string) => existsSync(join(fixture.root, path));
  const succeeds = (script: string, fault = '', input?: Buffer) => {
    const result = fixture.run(`export WAGO_SWITCH_WAIT=4 WAGO_SWITCH_RETRY=0\n${script}`, fault, input);
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    return result.stdout;
  };
  const status = () => parseSwitchStatus(succeeds(switchStatusScript(fixture.root)));
  const preparation = (bootHook?: string) =>
    prepareSwitchScript(token, { profile: 'cc100-751-9301-fw31-digital-v1', bootHook, testRoot: fixture.root });
  const prepare = (bootHook?: string) => succeeds(preparation(bootHook));
  const stage = () => {
    const bundle = readFileSync(join(fixture.root, 'bundle.tar'));
    const digest = createHash('sha256').update(bundle).digest('hex');
    succeeds(stageScript({ image, bytes: bundle.length, digest }, { testRoot: fixture.root }), '', bundle);
  };
  const launch = (fault = '', connection?: ConnectionSettings) =>
    succeeds(launchSwitchScript(token, connection, fixture.root), fault);
  /** The detached processes of this fixture's switch. */
  const processes = () =>
    readdirSync('/proc').filter((pid) => {
      if (!/^\d+$/.test(pid)) return false;
      try {
        return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(join(fixture.root, state, 'switch.sh'));
      } catch {
        return false;
      }
    });
  const until = async (reached: () => boolean) => {
    for (const deadline = Date.now() + 150_000; !reached();) {
      if (Date.now() > deadline)
        throw new Error(`Not reached. ${exists(state + '/switch.log') && fixture.read(state + '/switch.log')}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  const finished = async () => {
    await until(() => exists(state + '/result') && processes().length === 0);
    return fixture.read(state + '/result').trim();
  };
  /** The next start of the controller after its power was cut. */
  const boot = async (fault = '') => {
    await until(() => processes().length === 0);
    const { stderr } = fixture.run(
      `export WAGO_SWITCH_WAIT=4 WAGO_SWITCH_RETRY=0\n"$FIXTURE_ROOT/${bootHook}" start`,
      fault,
    );
    return stderr;
  };
  /** The old runtime as it was: container, data, settings and boot hook. */
  const expectOldRuntime = () => {
    expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago', running: true }]);
    expect(fixture.read(data + '/state.json')).toBe('old state');
    expect(exists(data + '/new-state')).toBe(false);
    expect(fixture.read(config + '/runtime.env')).toBe(oldEnvironment);
    expect(exists(config + '/runtime-ca.pem')).toBe(false);
    expect(exists(config + '/runtime-enabled')).toBe(true);
    expect(exists(bootHook)).toBe(false);
    expect(exists(state + '/previous')).toBe(false);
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
    fixture.file('bin/docker', docker, 0o700);
    // The switch lock says whether somebody is still working on a switch, so it has to be a real one.
    fixture.file(
      'bin/flock',
      `#!${process.env.PYTHON || '/usr/bin/python3'}\nimport fcntl,sys\nflags=fcntl.LOCK_EX|(fcntl.LOCK_NB if '-n' in sys.argv else 0)\ntry: fcntl.flock(int(sys.argv[-1]),flags)\nexcept OSError: sys.exit(1)\n`,
      0o700,
    );
  });
  afterEach(() => {
    for (const pid of processes()) process.kill(Number(pid), 'SIGKILL');
    fixture.dispose();
  });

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

  it('goes back by itself when the new runtime does not report in', async () => {
    prepare();
    stage();
    launch('silent');
    expect(await finished()).toBe('restored not-reported');
    expectOldRuntime();
    // The image that did not work would stay for good otherwise.
    expect(fixture.read('docker.log')).toContain('image rm sha256:fixture');
    expect(status()).toEqual({ state: 'restored', reason: 'not-reported', token });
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
    expectOldRuntime();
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

  describe('with a stand-in for the boot hook', () => {
    beforeEach(() => fixture.file(hook, quickHook('old'), 0o700));

    it('installs the boot hook of the new version', async () => {
      prepare(quickHook('new'));
      stage();
      launch();
      expect(await finished()).toBe('done');
      expect(fixture.read(hook)).toBe(quickHook('new'));
      expect(fixture.read(data + '/state.json')).toBe('new state');
    });

    it('goes back by itself when the new runtime does not start', async () => {
      prepare(quickHook('new'));
      stage();
      launch('start');
      expect(await finished()).toBe('restored start-failed');
      expectOldRuntime();
      expect(fixture.read(hook)).toBe(quickHook('old'));
    });

    it.each(['stop', 'rename', 'create', 'start'])(
      'restores at the next start of the controller after a power cut (docker %s)',
      async (command) => {
        prepare(quickHook('new'));
        stage();
        launch(`cut:${command}`);
        expect(await boot()).toBe('');
        expect(await finished()).toBe('restored interrupted');
        expectOldRuntime();
        expect(fixture.read(hook)).toBe(quickHook('old'));
      },
    );

    it('restores although the power is cut again and again while it does', async () => {
      prepare(quickHook('new'));
      stage();
      launch('cut:start');
      for (const command of ['stop', 'rm', 'rename', 'start']) {
        await boot(`cut:${command}`);
        expect(exists(state + '/result')).toBe(false);
      }
      await boot();
      expect(await finished()).toBe('restored interrupted');
      expectOldRuntime();
      expect(fixture.read(hook)).toBe(quickHook('old'));
    });

    it('keeps the new version when the power is cut after it reported in', async () => {
      prepare();
      stage();
      launch('cut:rm');
      await boot();
      expect(await finished()).toBe('done');
      expect(container()).toEqual([{ id: 'new-id', name: 'attraccess-wago', running: true }]);
      expect(exists(bootHook)).toBe(false);
    });

    it('does not take a container that an earlier switch left behind for the old runtime', async () => {
      const [old] = fixture.containers();
      fixture.setContainers([old, { ...old, id: 'stale-id', name: 'attraccess-wago.previous', running: false }]);
      prepare();
      stage();
      launch('silent');
      expect(await finished()).toBe('restored not-reported');
      expectOldRuntime();
    });

    it.each(['stop', 'rename', 'create'])(
      'gives the old runtime its renewed password after a power cut too (docker %s)',
      async (command) => {
        prepare();
        launch(`cut:${command}`, { ...connection, override: ['WAGO_MQTT_PASSWORD=renewed'] });
        await boot();
        expect(await finished()).toBe('restored interrupted');
        expect(fixture.containers()).toEqual([
          expect.objectContaining({ id: 'new-id', name: 'attraccess-wago', imageId: 'sha256:old', running: true }),
        ]);
        expect(fixture.read(config + '/runtime.env')).toBe(
          'KEEP=1\nWAGO_MQTT_URL=mqtt://old:1883\nWAGO_MQTT_PASSWORD=renewed\n',
        );
      },
    );

    it('keeps what it needs when the old runtime does not start, and tries again', async () => {
      prepare(quickHook('new'));
      stage();
      launch('dead');
      expect(await finished()).toBe('restore-failed start-failed');
      await boot('dead');
      expect(await finished()).toBe('restore-failed start-failed');
      // Another change is refused, as it would delete what is needed to go back, but starts a new try.
      const refused = fixture.run(preparation());
      expect(refused.status).toBe(1);
      expect(refused.stderr).toContain('still going back to its previous version');
      await until(() => exists(state + '/result') && fixture.read(state + '/result').startsWith('restored'));
      expect(await finished()).toBe('restored start-failed');
      expectOldRuntime();
      prepare();
    });

    it('keeps the data of an old runtime that started after all', async () => {
      prepare();
      stage();
      launch('dead');
      expect(await finished()).toBe('restore-failed start-failed');
      // Its supervisor got it going later, and it went on working.
      fixture.setContainers(fixture.containers().map((one) => ({ ...one, running: true })));
      fixture.file(data + '/state.json', 'newer state');
      expect(status()).toEqual({ state: 'restore-failed', reason: 'start-failed', token });
      await until(() => exists(state + '/result') && fixture.read(state + '/result').startsWith('restored'));
      expect(fixture.read(data + '/state.json')).toBe('newer state');
      expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago', running: true }]);
    });

    it('tries again when asked, without a restart of the controller, after Docker refused to go back', async () => {
      prepare();
      stage();
      launch('cut:create');
      await boot('fail:rename');
      expect(await finished()).toBe('restore-failed interrupted');
      expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago.previous', running: false }]);
      expect(status()).toEqual({ state: 'restore-failed', reason: 'interrupted', token });
      await until(() => exists(state + '/result') && fixture.read(state + '/result').startsWith('restored'));
      expect(await finished()).toBe('restored interrupted');
      expectOldRuntime();
    });

    it('refuses another change while one runs', () => {
      prepare();
      fixture.file(state + '/phase', 'switching');
      const refused = fixture.run(preparation());
      expect(refused.status).toBe(1);
      expect(refused.stderr).toContain('The runtime is being replaced');
    });
  });

  it('leaves the runtime alone when the switch was never launched', async () => {
    prepare();
    expect(status()).toEqual({ state: 'running', token });
    expect(await finished()).toBe('restored not-launched');
    expect(container()).toEqual([{ id: 'old-id', name: 'attraccess-wago', running: true }]);
    expect(fixture.read(config + '/runtime.env')).toBe(oldEnvironment);
    expect(fixture.read('docker.log')).not.toMatch(/^(stop|start|rename|rm) /m);
  });

  it('is idle without a journal', () => {
    expect(status()).toEqual({ state: 'idle' });
  });
});

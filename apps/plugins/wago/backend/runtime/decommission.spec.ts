import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { WAGO_DOUT } from '../host/hardware-deployment';
import { runtimeRemovalScript } from './decommission';

describe('decommissioning scripts against isolated FW31 fixtures', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const run = (script: string, fault = '') => {
    const result = fixture.run(script, fault);
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  const present = (path: string) => existsSync(join(fixture.root, path));
  const runtimePaths = [
    'etc/attraccess-wago',
    'var/lib/attraccess-wago',
    'var/lib/attraccess-wago-network-completed',
    'etc/rc.d/S99_zz_attraccess_wago',
    'tmp/attraccess-wago-runtime.tar',
  ];
  const installedRuntime = () => {
    fixture.setContainers([
      { id: 'runtime-id', name: 'attraccess-wago', running: true, restart: 'no', imageId: 'sha256:current' },
      { id: 'other-id', name: 'customer-app', running: true, restart: 'always', imageId: 'sha256:other' },
    ]);
    fixture.file('etc/attraccess-wago/runtime.env', 'MQTT_PASSWORD=fixture');
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.file('var/lib/attraccess-wago/state.json', '{"credentials":"fixture"}');
    fixture.file('var/lib/attraccess-wago-network-completed/receipt', 'fixture');
    fixture.file('etc/rc.d/S99_zz_attraccess_wago', '#!/bin/sh\n', 0o700);
    fixture.file('tmp/attraccess-wago-runtime.tar', 'bundle');
  };
  beforeEach(() => {
    fixture = fw31ShellFixture();
    fixture.file('daemon', 'running');
  });
  afterEach(() => fixture.dispose());

  it('removes the runtime, its image and its state while other containers stay, and can run again', () => {
    installedRuntime();
    expect(run(runtimeRemovalScript(fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
    expect(fixture.containers().map((container) => container.name)).toEqual(['customer-app']);
    expect(JSON.parse(fixture.read('images.json'))).toEqual(['sha256:other']);
    expect(runtimePaths.filter(present)).toEqual([]);
    expect(run(runtimeRemovalScript(fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
  });

  it('tells the runtime to switch every output off before stopping it, and switches the onboard outputs off', () => {
    installedRuntime();
    // Records whether the marker was in place when the runtime received its stop signal.
    renameSync(join(fixture.root, 'bin/docker'), join(fixture.root, 'bin/docker-real'));
    fixture.file(
      'bin/docker',
      `#!/bin/sh
case " $* " in *" stop "*) test -f "$FIXTURE_ROOT/var/lib/attraccess-wago/decommission" && : > "$FIXTURE_ROOT/marked-at-stop" ;; esac
exec "$FIXTURE_ROOT/bin/docker-real" "$@"
`,
      0o700,
    );
    fixture.file(WAGO_DOUT, '13');
    expect(run(runtimeRemovalScript(fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
    expect(present('marked-at-stop')).toBe(true);
    expect(fixture.read(WAGO_DOUT)).toBe('0');
    expect(present('var/lib/attraccess-wago')).toBe(false);
  });

  it('removes the runtime of a controller without an onboard output register', () => {
    installedRuntime();
    rmSync(join(fixture.root, WAGO_DOUT));
    expect(run(runtimeRemovalScript(fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
    expect(present(WAGO_DOUT)).toBe(false);
  });

  it.each(['docker-list-failed', 'stop-failed', 'remove-stuck', 'image-remove-failed'])(
    'keeps the runtime state when Docker reports %s, so removal can be retried',
    (fault) => {
      installedRuntime();
      const failed = run(runtimeRemovalScript(fixture.root), fault);
      expect(failed.status).not.toBe(0);
      expect(present('var/lib/attraccess-wago/state.json')).toBe(true);
      // A runtime that survived the failed stop still switches every output off when it is stopped later.
      expect(present('var/lib/attraccess-wago/decommission')).toBe(true);
      // The runtime can no longer be restarted by the supervisor or at boot.
      expect(present('etc/attraccess-wago/runtime-enabled')).toBe(false);
      expect(run(runtimeRemovalScript(fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
    },
  );
});

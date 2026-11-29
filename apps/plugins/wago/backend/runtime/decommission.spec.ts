import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { WAGO_DOUT } from '../host/hardware-deployment';
import {
  decommissionVerificationScript,
  managementRemovalScript,
  runtimeRemovalScript,
  stockRootPasswordScript,
} from './decommission';

const token = 'a'.repeat(32);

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
  const managementPaths = [
    'etc/attraccess-wago-management',
    'etc/sudoers.d/attraccess-wago',
    'usr/sbin/attraccess-wago-management',
    'etc/rc.d/S01_attraccess_recovery',
    'etc/rc.d/S99_zy_attraccess_recovery',
    'home/attraccess',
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
  const installedManagement = () => {
    fixture.file('etc/attraccess-wago-management/token', token + '\n');
    fixture.file('etc/attraccess-wago-management/owned-account', '');
    fixture.file('etc/sudoers.d/attraccess-wago', 'attraccess ALL=(root) NOPASSWD: fixture\n');
    fixture.file('usr/sbin/attraccess-wago-management', '#!/bin/sh\n', 0o700);
    fixture.file('etc/rc.d/S01_attraccess_recovery', '#!/bin/sh\n', 0o700);
    fixture.file('etc/rc.d/S99_zy_attraccess_recovery', '#!/bin/sh\n', 0o700);
    fixture.file('home/attraccess/.ssh/authorized_keys', 'ssh-ed25519 fixture\n');
    fixture.file('etc/group', fixture.read('etc/group') + 'attraccess:x:1001:\n');
    fixture.file('account', 'attraccess');
    const tool = (name: string, body: string) => fixture.file('bin/' + name, `#!/bin/sh\n${body}\n`, 0o700);
    tool('id', 'test -e "$FIXTURE_ROOT/account"');
    tool('userdel', 'test "$1" = attraccess && rm "$FIXTURE_ROOT/account"');
    tool('groupdel', 'sed -i "/^attraccess:/d" "$FIXTURE_ROOT/etc/group"');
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

  it('removes the managed SSH account, keys, sudo rule and recovery hooks, and can run again', () => {
    installedManagement();
    expect(run(managementRemovalScript(token, fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
    expect(managementPaths.filter(present)).toEqual([]);
    expect(present('account')).toBe(false);
    expect(fixture.read('etc/group')).not.toContain('attraccess:');
    expect(run(managementRemovalScript(token, fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
  });

  it('leaves an account that Attraccess did not create', () => {
    installedManagement();
    fixture.file('etc/attraccess-wago-management/not-owned', '');
    run(`rm ${join(fixture.root, 'etc/attraccess-wago-management/owned-account')}`);
    expect(run(managementRemovalScript(token, fixture.root)).status).toBe(0);
    expect(present('account')).toBe(true);
    expect(present('home/attraccess/.ssh/authorized_keys')).toBe(true);
  });

  it.each([
    ['another server owns the management', 'token', 'b'.repeat(32)],
    ['bootstrap SSH is not restored', 'cutover', ''],
  ])('changes nothing while %s', (_reason, file, content) => {
    installedManagement();
    fixture.file('etc/attraccess-wago-management/' + file, content);
    expect(run(managementRemovalScript(token, fixture.root)).status).not.toBe(0);
    expect(managementPaths.filter((path) => !present(path))).toEqual([]);
  });

  it('sets the factory root password on standard input', () => {
    fixture.file('bin/passwd', '#!/bin/sh\ntest "$1" = root && cat > "$FIXTURE_ROOT/passwd-input"\n', 0o700);
    expect(run(stockRootPasswordScript())).toMatchObject({ status: 0, stdout: 'OK\n' });
    expect(fixture.read('passwd-input')).toBe('wago\nwago\n');
  });

  it('verifies that nothing of the commissioning is left', () => {
    installedRuntime();
    installedManagement();
    expect(run(decommissionVerificationScript(fixture.root)).status).not.toBe(0);
    expect(run(runtimeRemovalScript(fixture.root)).status).toBe(0);
    expect(run(managementRemovalScript(token, fixture.root)).status).toBe(0);
    expect(run(decommissionVerificationScript(fixture.root))).toMatchObject({ status: 0, stdout: 'OK\n' });
  });
});

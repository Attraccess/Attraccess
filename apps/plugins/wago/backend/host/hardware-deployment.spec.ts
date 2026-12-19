import { chmodSync, existsSync, lstatSync, mkdirSync, renameSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { cc100DeviceTrees, fw31Model, fw31Revisions } from '../fixtures/fw31-identity';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { wagoCodesysClassificationShell } from './codesys-classification';
import { CommissioningProgressReader, commissioningCheckpoints } from '../commissioning/delivery/progress';
import {
  WAGO_DIN,
  WAGO_DOUT,
  WAGO_RUN_LEDS,
  parseWagoHardwareDeploymentReport,
  wagoDockerProvisionFinishScript,
  wagoDockerProvisionRecoveryScript,
  wagoHardwareDeploymentDockerArgs,
  wagoHardwareDeploymentReportScript,
} from './hardware-deployment';
import { wagoRuntimeBootScript } from '../runtime/boot';
import { wagoCommissioningPreparationScript, wagoDockerProvisionScript } from './commissioning-preparation';

describe('FW31 destructive commissioning shell (isolated vendor command fixtures)', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const token = 'a'.repeat(32);
  const journal = 'etc/attraccess-wago/docker-provision';
  const prepare = (fault = '') => fixture.run(wagoCommissioningPreparationScript(token, fixture.root), fault);
  const report = () => fixture.run(wagoHardwareDeploymentReportScript(fixture.root));
  const recover = (fault = '') => fixture.run(wagoDockerProvisionRecoveryScript(token, fixture.root), fault);
  const finish = () => fixture.run(wagoDockerProvisionFinishScript(token, 'restored', fixture.root));
  const stopAfterRetry = () =>
    fixture.file(
      'bin/sleep',
      `#!/bin/sh
if test "$1" = 30; then
  test -f "$FIXTURE_ROOT/etc/attraccess-wago/runtime-enabled" || exit 99
  touch "$FIXTURE_ROOT/retry-enabled"
  rm "$FIXTURE_ROOT/etc/attraccess-wago/runtime-enabled"
fi
`,
      0o700,
    );
  const activePlc = () => {
    fixture.file('plc', 'running');
    fixture.file('etc/specific/rtsversion', '1');
    symlinkSync(join(fixture.root, 'etc/init.d/runtime'), join(fixture.root, 'etc/rc.d/S98_runtime'));
  };
  beforeEach(() => {
    fixture = fw31ShellFixture();
  });
  afterEach(() => fixture.dispose());
  it('reports software support read-only and strictly parses the enum-only contract', () => {
    const r = report();
    expect(r.status).toBe(0);
    expect(parseWagoHardwareDeploymentReport(r.stdout)).toMatchObject({
      platform: 'supported',
      hardware: 'accessible',
      docker: 'running',
      exclusivity: 'clear',
      provision: 'prepare-controller',
      qualification: 'software-supported',
    });
    expect(() => parseWagoHardwareDeploymentReport(r.stdout.trimEnd())).toThrow();
    expect(() => parseWagoHardwareDeploymentReport(r.stdout.replace('hardware=accessible', 'version=1'))).toThrow();
    expect(existsSync(join(fixture.root, 'vendor.log'))).toBe(false);
    expect(fixture.read(WAGO_DIN)).toBe('5');
    expect(fixture.read(WAGO_DOUT)).toBe('2');
  });

  it('waits for an active supervisor gate before starting the owned preparation journal', () => {
    const result = prepare('supervisor-lock-held');
    expect(result.status).toBe(0);
    const progress = jest.fn();
    new CommissioningProgressReader(progress).write(result.stdout);
    expect(progress.mock.calls.map(([checkpoint]) => checkpoint)).toEqual(Object.keys(commissioningCheckpoints));
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(true);
    expect(result.stderr).not.toContain('Another runtime transaction holds the controller lock');
  });

  it('pins vendor subprocess Docker commands to the local socket despite an inherited remote context', () => {
    const script =
      'export DOCKER_CONTEXT=untrusted DOCKER_HOST=tcp://untrusted:2375\n' +
      wagoCommissioningPreparationScript(token, fixture.root);
    expect(fixture.run(script).status).toBe(0);
  });

  it('falls back from BusyBox setpriv to capsh for report and preparation', () => {
    expect(fixture.run(wagoHardwareDeploymentReportScript(fixture.root), 'busybox-setpriv').stdout).toContain(
      'hardware=accessible',
    );
    expect(prepare('busybox-setpriv').status).toBe(0);
    expect(fixture.read('privilege.log')).toContain('capsh');
  });

  it('prepares with capsh even when setpriv is absent', () => {
    rmSync(join(fixture.root, 'bin/setpriv'));
    expect(prepare().status).toBe(0);
  });

  it('rejects unverified privileges before preparation mutations', () => {
    fixture.file(
      'privilege-status',
      fixture.read('privilege-status').replace('CapBnd: 0000000000000000', 'CapBnd: 0000000000000001'),
    );
    expect(prepare().stderr).toContain('permission-tool-unavailable');
    expect(existsSync(join(fixture.root, journal))).toBe(false);
    expect(existsSync(join(fixture.root, 'vendor.log'))).toBe(false);
    expect(existsSync(join(fixture.root, 'permission-tests.log'))).toBe(false);
  });

  it.each([
    ['missing REVISIONS', 'etc/REVISIONS', null],
    ['wrong REVISIONS', 'etc/REVISIONS', fw31Revisions.replace('(31)', '(32)')],
    ['duplicate REVISIONS firmware', 'etc/REVISIONS', fw31Revisions.repeat(2)],
    ['model mismatch', 'sys/firmware/devicetree/base/model', fw31Model.replace('751-9301', '751-9302')],
    ['missing compatible', 'sys/firmware/devicetree/base/compatible', null],
    [
      'compatible of another variant',
      'sys/firmware/devicetree/base/compatible',
      cc100DeviceTrees['751-9401'].compatible,
    ],
    ['751-9402 device tree', 'sys/firmware/devicetree/base/compatible', cc100DeviceTrees['751-9402'].compatible],
  ] as const)('rejects invalid identity before changing the controller: %s', (_scenario, path, content) => {
    if (content === null) rmSync(join(fixture.root, path));
    else fixture.file(path, content);
    expect(report().stdout).toContain('platform=unsupported-firmware');
    const result = prepare();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('unsupported-firmware');
    expect(existsSync(join(fixture.root, journal))).toBe(false);
    expect(existsSync(join(fixture.root, 'vendor.log'))).toBe(false);
  });

  it('always stops and permanently disables active CODESYS before granting exact UID permissions', () => {
    activePlc();
    chmodSync(join(fixture.root, WAGO_DIN), 0o444);
    chmodSync(join(fixture.root, WAGO_DOUT), 0o666);
    fixture.file('owners.json', '{}');
    expect(report().stdout).toContain('exclusivity=codesys-active');
    expect(prepare().status).toBe(0);
    expect(fixture.read('vendor.log')).toContain(
      'runtime stop 1\nruntime stop 2\nconfig_runtime --wait runtime-version=0 force-new-version=yes restart-server=NO',
    );
    expect(fixture.read('plc')).toBe('stopped');
    expect(fixture.read('etc/specific/rtsversion')).toBe('0');
    expect(existsSync(join(fixture.root, 'etc/rc.d/S98_runtime'))).toBe(false);
    expect(statSync(join(fixture.root, WAGO_DIN)).mode & 0o777).toBe(0o400);
    expect(statSync(join(fixture.root, WAGO_DOUT)).mode & 0o777).toBe(0o600);
    expect(fixture.read(WAGO_DOUT)).toBe('2');
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(true);
    expect(prepare().status).toBe(0);
  });

  it('stops a stale active PLC when the selected runtime is already zero', () => {
    fixture.file('plc', 'running');
    expect(prepare('codesys2').status).toBe(0);
    expect(fixture.read('plc')).toBe('stopped');
  });

  it('removes the default runtime boot link a firmware update restores next to selection zero', () => {
    // FW 04.10.06(32) after an update: settings keep selection 0, the new image brings S98_runtime back.
    fixture.file('etc/specific/rtsversion', '0');
    symlinkSync('../init.d/runtime', join(fixture.root, 'etc/rc.d/S98_runtime'));
    expect(prepare().status).toBe(0);
    expect(existsSync(join(fixture.root, 'etc/rc.d/S98_runtime'))).toBe(false);
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(true);
  });

  it('keeps a runtime boot link that points elsewhere and fails closed', () => {
    fixture.file('etc/specific/rtsversion', '0');
    symlinkSync(join(fixture.root, 'etc/init.d/dockerd'), join(fixture.root, 'etc/rc.d/S98_runtime'));
    expect(prepare().stderr).toContain('codesys-boot-enabled');
    expect(existsSync(join(fixture.root, 'etc/rc.d/S98_runtime'))).toBe(true);
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
  });

  it.each(['absent', 'broken'])('rejects vendor success with nonzero selection and an %s enabled link', (kind) => {
    fixture.file('etc/specific/rtsversion', '1');
    if (kind === 'broken')
      symlinkSync(join(fixture.root, 'missing-runtime'), join(fixture.root, 'etc/rc.d/S98_runtime'));
    const owners = fixture.read('owners.json');
    expect(prepare().stderr).toContain('codesys-boot-enabled');
    expect(fixture.read('etc/specific/rtsversion')).toBe('1');
    expect(fixture.read('owners.json')).toBe(owners);
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
  });

  it('finishes the disable when the vendor tool clears the selection but leaves the boot link', () => {
    activePlc();
    expect(prepare('codesys-boot-stuck').status).toBe(0);
    expect(fixture.read('etc/specific/rtsversion')).toBe('0');
    expect(existsSync(join(fixture.root, 'etc/rc.d/S98_runtime'))).toBe(false);
  });

  it.each(['codesys-stop-failed', 'codesys-stop-stuck', 'codesys-disable-failed'])(
    'fails closed without IO ownership or runtime start when %s',
    (fault) => {
      activePlc();
      fixture.file('owners.json', '{}');
      expect(prepare(fault).status).not.toBe(0);
      expect(fixture.read('owners.json')).toBe('{}');
      expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
      expect(fixture.containers()).toEqual([]);
    },
  );

  it.each(['missing', 'directory', 'symlink'])('rejects a %s output register', (kind) => {
    rmSync(join(fixture.root, WAGO_DOUT));
    if (kind === 'directory') mkdirSync(join(fixture.root, WAGO_DOUT));
    if (kind === 'symlink') symlinkSync(join(fixture.root, WAGO_DIN), join(fixture.root, WAGO_DOUT));
    expect(prepare().status).not.toBe(0);
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
  });

  it.each(['chown-failed', 'privilege-tools-unavailable', 'io-permissions'])('fails closed for %s', (fault) => {
    expect(prepare(fault).status).not.toBe(0);
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
  });

  it('uses firmware install/activate and enables the vendor boot hook without downloading binaries', () => {
    fixture.file('daemon', 'stopped');
    renameSync(join(fixture.root, 'etc/rc.d/S99_docker'), join(fixture.root, 'etc/rc.d/disabled/S99_docker'));
    expect(report().stdout).toContain('provision=install-vendor-runtime');
    expect(prepare().status).toBe(0);
    expect(fixture.read('vendor.log')).toContain('config_docker install\nconfig_docker activate\ndockerd start\n');
    expect(existsSync(join(fixture.root, 'etc/rc.d/S99_docker'))).toBe(true);
    expect(fixture.read('daemon')).toBe('running');
  });

  it('activates installed stopped Docker despite existing storage and prior workload metadata', () => {
    fixture.file('daemon', 'stopped');
    fixture.file('home/docker/containers/old/config.v2.json', '{}');
    expect(report().stdout).toContain('docker=installed-stopped');
    expect(prepare().status).toBe(0);
    expect(fixture.read('vendor.log')).not.toContain('config_docker install');
    expect(fixture.read('vendor.log')).toContain('config_docker activate');
  });

  it('retains a retryable owned journal until Docker permits verified containment', () => {
    fixture.file('daemon', 'stopped');
    expect(prepare('docker-activate-failed').stderr).toContain('docker-activation-failed');
    expect(recover().status).not.toBe(0);
    expect(existsSync(join(fixture.root, journal, 'restored'))).toBe(false);
    fixture.file('daemon', 'running');
    expect(recover().status).toBe(0);
    expect(finish().status).toBe(0);
    expect(recover().status).toBe(0);
    expect(finish().status).toBe(0);
    expect(fixture.read('daemon')).toBe('running');
  });

  it('does not fabricate install support when a firmware binary is missing', () => {
    rmSync(join(fixture.root, 'bin/dockerd'));
    expect(prepare().status).not.toBe(0);
    expect(existsSync(join(fixture.root, 'vendor.log'))).toBe(false);
  });

  it.each([WAGO_DOUT, '/sys', '/'])('rejects other output writers with bind %s', (source) => {
    fixture.setContainers([
      { id: 'other', name: 'other', running: false, mounts: [source === '/' ? '/' : join(fixture.root, source)] },
    ]);
    expect(prepare().stderr).toContain('output-container-conflict');
  });

  it('rejects another container that has the output passed through as a device', () => {
    fixture.setContainers([{ id: 'other', name: 'other', running: false, devices: [join(fixture.root, WAGO_DOUT)] }]);
    expect(prepare().stderr).toContain('output-container-conflict');
  });

  it('accepts other containers whose devices are not the onboard output', () => {
    fixture.setContainers([
      { id: 'other', name: 'other', running: false, devices: [join(fixture.root, 'etc/os-release')] },
    ]);
    expect(prepare().stderr).not.toContain('output-container-conflict');
  });

  it('rejects privileged competitors even when Docker lists no explicit output bind', () => {
    fixture.setContainers([{ id: 'other', name: 'other', running: false, privileged: true }]);
    expect(prepare().stderr).toContain('output-container-conflict');
  });

  it('stops the exact owned predecessor and disables its unsafe restart before takeover', () => {
    fixture.setContainers([
      {
        id: 'old',
        name: 'attraccess-wago',
        running: true,
        restart: 'unless-stopped',
        mounts: [join(fixture.root, WAGO_DOUT)],
      },
    ]);
    expect(prepare().status).toBe(0);
    expect(fixture.containers()[0]).toMatchObject({ running: false, restart: 'no' });
  });

  it.each(['ps-failed', 'docker-info-failed', 'docker-list-failed', 'locked'])(
    'refuses uncertain state: %s',
    (fault) => {
      expect(prepare(fault).status).not.toBe(0);
    },
  );

  it('rejects an unrelated journal token and exposes explicit action validation', () => {
    expect(() =>
      wagoDockerProvisionScript({
        token: token,
        action: 'start-installed-runtime',
        reviewedDockerActivation: false,
      }),
    ).toThrow();
    expect(() => wagoCommissioningPreparationScript('invalid')).toThrow();
    fixture.file(journal + '/token', 'b'.repeat(32));
    fixture.file(journal + '/mode', 'destructive');
    expect(prepare().stderr).toContain('token mismatch');
    expect(recover().stderr).toContain('token mismatch');
  });

  it('recovers a preflight-only failure without requiring an old workload snapshot', () => {
    expect(recover().status).toBe(0);
    expect(finish().status).toBe(0);
    expect(recover().status).toBe(0);
    expect(fixture.containers()).toEqual([]);
  });

  it('contains legacy activation effects without restoring CODESYS or vendor networking', () => {
    fixture.file(journal + '/token', token);
    fixture.file(journal + '/prior', 'stopped');
    fixture.file(journal + '/started', '');
    fixture.file(journal + '/start-intent', '');
    expect(recover().status).toBe(0);
    expect(finish().status).toBe(0);
    expect(fixture.read('daemon')).toBe('running');
    expect(existsSync(join(fixture.root, 'vendor.log'))).toBe(false);
  });

  it('retains incomplete legacy integrity metadata rather than deleting it', () => {
    fixture.file(journal + '/token', token);
    fixture.file(journal + '/prior', 'stopped');
    fixture.file(journal + '/os-release', fixture.read('etc/os-release'));
    expect(recover().stderr).toContain('Incomplete firmware/service context');
  });

  it('retains recovery ownership when dockerd is absent but an owned writer may survive', () => {
    fixture.file(journal + '/token', token);
    fixture.file(journal + '/mode', 'destructive');
    fixture.file('daemon', 'stopped');
    fixture.setContainers([{ id: 'survivor', name: 'attraccess-wago', running: true }]);
    expect(recover().status).not.toBe(0);
    expect(existsSync(join(fixture.root, journal, 'restored'))).toBe(false);
    expect(fixture.containers()[0].running).toBe(true);
  });

  it('does not follow a planted fixed boot staging symlink', () => {
    fixture.file('unrelated-root-file', 'unchanged');
    symlinkSync(join(fixture.root, 'unrelated-root-file'), join(fixture.root, 'etc/attraccess-wago/runtime-boot.next'));
    expect(prepare().status).toBe(0);
    expect(fixture.read('unrelated-root-file')).toBe('unchanged');
    expect(lstatSync(join(fixture.root, 'etc/rc.d/S99_zz_attraccess_wago')).isSymbolicLink()).toBe(false);
  });

  it.each([journal, `etc/attraccess-wago/docker-provision.completed-${token}`])(
    'rejects a non-root-owned retained preparation journal: %s',
    (path) => {
      fixture.file(path + '/token', token);
      fixture.file(path + '/mode', 'destructive');
      fixture.file('owners.json', JSON.stringify({ ['/' + path]: '20000:20000' }));
      expect(prepare().stderr).toContain('Unsafe preparation journal ownership');
      expect(recover().stderr).toContain('Unsafe preparation journal ownership');
      expect(existsSync(join(fixture.root, path, 'started'))).toBe(false);
    },
  );

  it('contains a boot start when its supervisor cannot acknowledge startup', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: false, restart: 'no' }]);
    const result = fixture.run('set -- start\n' + wagoRuntimeBootScript(fixture.root), 'supervisor-launch-failed');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Runtime supervisor launch unverified');
    expect(fixture.containers()[0]).toMatchObject({ running: false, restart: 'no' });
  });

  it('waits for supervisor readiness outside the initial hardware gate deadline', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: false, restart: 'no' }]);
    fixture.file(
      'bin/timeout',
      fixture
        .read('bin/timeout')
        .replace(
          'FIXTURE_CALLER_PID:String(process.ppid)',
          "FIXTURE_CALLER_PID:String(process.ppid),FIXTURE_GATE_ACTIVE:process.env.FIXTURE_GATE_ACTIVE || (args[3].endsWith('/S99_zz_attraccess_wago')?'yes':'')",
        ),
      0o700,
    );
    fixture.file(
      'bin/nohup',
      fixture
        .read('bin/nohup')
        .replace(
          'set -eu',
          'set -eu\nif test "${FIXTURE_GATE_ACTIVE:-}" = yes; then touch "$FIXTURE_ROOT/nested-readiness"; exit 1; fi',
        ),
      0o700,
    );
    const result = fixture.run('set -- start\n' + wagoRuntimeBootScript(fixture.root));
    expect(result.status).toBe(0);
    expect(existsSync(join(fixture.root, 'nested-readiness'))).toBe(false);
    expect(fixture.containers()[0].running).toBe(true);
  });

  it('retries a transient gate failure without losing enablement and retains its diagnostic', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
    fixture.file(
      'etc/rc.d/S99_zz_attraccess_wago',
      `#!/bin/sh
if test ! -f "$FIXTURE_ROOT/first-gate"; then
  touch "$FIXTURE_ROOT/first-gate"
  echo 'host observation timed out' >&2
  exit 124
fi
test -f "$FIXTURE_ROOT/etc/attraccess-wago/runtime-enabled" || exit 99
docker --host unix:///var/run/docker.sock start attraccess-wago >/dev/null
touch "$FIXTURE_ROOT/recovered"
echo started
`,
      0o700,
    );
    fixture.file(
      'bin/sleep',
      `#!/bin/sh
if test -f "$FIXTURE_ROOT/recovered"; then
  rm "$FIXTURE_ROOT/etc/attraccess-wago/runtime-enabled"
else
  echo "$1" >> "$FIXTURE_ROOT/retry-delays"
fi
`,
      0o700,
    );
    const result = fixture.run('set -- supervise\n' + wagoRuntimeBootScript(fixture.root));
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
    expect(fixture.read('retry-delays')).toBe('30\n');
    expect(fixture.read('etc/attraccess-wago/supervisor.last-error')).toContain('host observation timed out');
    expect(fixture.read('etc/attraccess-wago/supervisor.last-error')).toContain('exit=124');
    expect(fixture.containers()[0].running).toBe(true);
    const calls = fixture.read('docker.log');
    expect(calls.indexOf('stop attraccess-wago')).toBeLessThan(calls.indexOf('start attraccess-wago'));
  });

  it('contains a supervisor failure to execute its gate', () => {
    stopAfterRetry();
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
    fixture.file('etc/rc.d/S99_zz_attraccess_wago', '#!/absent/fixture-interpreter\n', 0o700);
    expect(fixture.run('set -- supervise\n' + wagoRuntimeBootScript(fixture.root)).status).toBe(0);
    expect(existsSync(join(fixture.root, 'retry-enabled'))).toBe(true);
    expect(fixture.read('etc/attraccess-wago/supervisor.last-error')).toContain('exit=');
    expect(fixture.containers()[0].running).toBe(false);
  });

  it('bounds both complete gate entry points to 300 seconds with a five-second kill grace', () => {
    const script = wagoRuntimeBootScript();
    expect(script).toContain('observation=$(timeout -k 5 300 "$hook" "$cycle" 8>&- 2>"$gate_error")');
    expect(script).toContain('if timeout -k 5 300 "$hook" "$action-checked"; then');
    expect(script.match(/timeout -k 5 300 "\$hook"/g)).toHaveLength(2);
  });

  it('runs exactly the pre-grant and pre-start IO scans in a complete supervisor cycle', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
    const script = wagoRuntimeBootScript(fixture.root)
      .replaceAll('wago_host_io_guard() {', 'wago_host_io_guard() {\nprintf "scan\\n" >> "$FIXTURE_ROOT/gate-order"')
      .replaceAll('chown 10001:10001', 'printf "grant\\n" >> "$FIXTURE_ROOT/gate-order"\nchown 10001:10001');
    const result = fixture.run('set -- cycle\n' + script);
    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({
      status: 0,
      stdout: 'running\n',
      stderr: '',
    });
    expect(fixture.read('gate-order').trim().split('\n')).toEqual(['scan', 'grant', 'scan']);
  });

  it.each(['start', 'supervise'])(
    'contains an overall %s observation timeout without acknowledging readiness',
    (action) => {
      if (action === 'supervise') stopAfterRetry();
      fixture.file('etc/attraccess-wago/runtime-enabled', '');
      const request = `etc/attraccess-wago/supervisor-start.${token}`;
      fixture.file(request + '/pending', '');
      fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
      const result = fixture.run(`set -- ${action}\n` + wagoRuntimeBootScript(fixture.root), 'gate-timeout');
      expect(result.status).toBe(action === 'supervise' ? 0 : 124);
      expect(fixture.containers()[0].running).toBe(false);
      expect(existsSync(join(fixture.root, 'etc/attraccess-wago/runtime-enabled'))).toBe(action === 'start');
      if (action === 'supervise') {
        expect(existsSync(join(fixture.root, 'retry-enabled'))).toBe(true);
        expect(fixture.read('etc/attraccess-wago/supervisor.last-error')).toContain('exit=124');
      }
      expect(existsSync(join(fixture.root, request, 'ready'))).toBe(false);
      expect(fixture.read('docker.log')).not.toContain('start attraccess-wago');
    },
  );

  it.each(['ps-failed', 'docker-list-failed', 'docker-inspect-failed', 'readlink-failed'])(
    'contains an already running runtime when boot observation fails: %s',
    (fault) => {
      fixture.file('etc/attraccess-wago/runtime-enabled', '');
      fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
      expect(fixture.run('set -- start\n' + wagoRuntimeBootScript(fixture.root), fault).status).not.toBe(0);
      expect(fixture.read('docker.log')).toContain('stop attraccess-wago');
      expect(fixture.containers()[0].running).toBe(false);
    },
  );

  it('reports boot stop failure without declaring a surviving runtime stopped', () => {
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
    expect(fixture.run('set -- stop\n' + wagoRuntimeBootScript(fixture.root), 'stop-failed').status).not.toBe(0);
    expect(fixture.containers()[0].running).toBe(true);
  });

  it('refuses a successful stop command whose postcondition still reports a running predecessor', () => {
    fixture.setContainers([{ id: 'old', name: 'attraccess-wago', running: true, restart: 'unless-stopped' }]);
    expect(prepare('stop-stuck').stderr).toContain('Cannot verify previous runtime containment');
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
  });

  it('contains the predecessor before a failed CODESYS stop can interrupt preparation', () => {
    activePlc();
    fixture.setContainers([{ id: 'old', name: 'attraccess-wago', running: true, restart: 'unless-stopped' }]);
    expect(prepare('codesys-stop-failed').status).not.toBe(0);
    expect(fixture.containers()[0]).toMatchObject({ running: false, restart: 'no' });
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
  });

  it('blocks an unowned open writable DOUT descriptor before changing IO permissions', () => {
    fixture.file('proc/99/comm', 'writer\n');
    fixture.file('proc/99/status', 'Uid: 20000 20000 20000 20000\nGid: 20000 20000 20000 20000\nGroups: 20000\n');
    fixture.file('proc/99/stat', '99 (writer) S ' + '0 '.repeat(18) + '999\n');
    fixture.file('proc/99/fdinfo/7', 'flags: 0100001\n');
    mkdirSync(join(fixture.root, 'proc/99/fd'));
    symlinkSync(join(fixture.root, WAGO_DOUT), join(fixture.root, 'proc/99/fd/7'));
    const owners = fixture.read('owners.json');
    expect(
      fixture.run(`root='${fixture.root}'\n${wagoCodesysClassificationShell()}\nwago_codesys_classify`).stdout,
    ).toBe('inactive\n');
    const result = prepare();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('unknown');
    expect(fixture.read('owners.json')).toBe(owners);
    expect(existsSync(join(fixture.root, journal, 'started'))).toBe(false);
  });

  it('rejects an alternate runtime boot link after the canonical entry is disabled', () => {
    symlinkSync(join(fixture.root, 'etc/init.d/runtime'), join(fixture.root, 'etc/rc.d/S97_plc'));
    expect(prepare().stderr).toContain('codesys-boot-enabled');
  });

  it('rejects a Docker boot entry pointing to an unrelated executable', () => {
    rmSync(join(fixture.root, 'etc/rc.d/S99_docker'));
    symlinkSync(join(fixture.root, 'etc/init.d/runtime'), join(fixture.root, 'etc/rc.d/S99_docker'));
    expect(prepare().status).not.toBe(0);
  });

  it('rejects vendor activation from SD boot before calling the mutation', () => {
    fixture.file('daemon', 'stopped');
    expect(prepare('sd-card').stderr).toContain('Unsupported Docker boot medium');
    expect(fixture.read('vendor.log')).not.toContain('config_docker');
  });

  it('rechecks active CODESYS before a supervised crash retry', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
    fixture.file(
      'bin/sleep',
      `#!${process.execPath}
const fs=require('node:fs'),root=process.env.FIXTURE_ROOT;
if(process.argv[2]==='30'){fs.rmSync(root+'/etc/attraccess-wago/runtime-enabled');process.exit(0);}
const state=JSON.parse(fs.readFileSync(root+'/containers.json','utf8'));
state[0].running=false;fs.writeFileSync(root+'/containers.json',JSON.stringify(state));
fs.rmSync(root+'/proc/42',{recursive:true,force:true});fs.writeFileSync(root+'/plc','running');
fs.mkdirSync(root+'/proc/77',{recursive:true});fs.writeFileSync(root+'/proc/77/comm','codesys3\\n');
fs.writeFileSync(root+'/proc/77/stat','77 (codesys3) S '+'0 '.repeat(18)+'77'+' 0'.repeat(30)+'\\n');
fs.writeFileSync(root+'/proc/77/exe','synthetic runtime executable');
`,
      0o700,
    );
    const result = fixture.run('set -- supervise\n' + wagoRuntimeBootScript(fixture.root));
    expect(result.status).toBe(0);
    expect(fixture.read('etc/attraccess-wago/supervisor.last-error')).toContain('codesys-active');
    expect(fixture.read('docker.log')).not.toContain('start attraccess-wago');
    expect(fixture.containers()[0].running).toBe(false);
  });

  it('cools down after five consecutive crash starts without delegating a retry to Docker', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: false, restart: 'no' }]);
    // Exercise the supervisor's counter without repeating six full hardware
    // gates. The real watch gate's refusal to start is checked separately below.
    fixture.file(
      'etc/rc.d/S99_zz_attraccess_wago',
      `#!/bin/sh
set -eu
printf '%s\\n' "$1" >> "$FIXTURE_ROOT/gate-actions"
case "$1" in
  cycle)
    docker --host unix:///var/run/docker.sock start attraccess-wago >/dev/null
    echo started ;;
  watch) echo 'Fixture watch refused restart' >&2; exit 1 ;;
  *) exit 99 ;;
esac
`,
      0o700,
    );
    fixture.file(
      'bin/sleep',
      `#!${process.execPath}
const fs=require('node:fs'),root=process.env.FIXTURE_ROOT;
if(process.argv[2]==='30'){fs.rmSync(root+'/etc/attraccess-wago/runtime-enabled');process.exit(0);}
const state=JSON.parse(fs.readFileSync(root+'/containers.json','utf8'));
state[0].running=false;fs.writeFileSync(root+'/containers.json',JSON.stringify(state));
fs.rmSync(root+'/proc/42',{recursive:true,force:true});
`,
      0o700,
    );
    const result = fixture.run('set -- supervise\n' + wagoRuntimeBootScript(fixture.root));
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(0);
    expect(fixture.read('etc/attraccess-wago/supervisor.last-error')).toContain('Fixture watch refused restart');
    expect(fixture.read('gate-actions').trim().split('\n')).toEqual([
      'cycle',
      'cycle',
      'cycle',
      'cycle',
      'cycle',
      'watch',
    ]);
    expect(
      fixture
        .read('docker.log')
        .split('\n')
        .filter((line) => line === 'start attraccess-wago'),
    ).toHaveLength(5);
    expect(fixture.containers()[0]).toMatchObject({ running: false, restart: 'no' });
    expect(existsSync(join(fixture.root, 'etc/attraccess-wago/runtime-enabled'))).toBe(false);
  }, 65000);

  it('refuses a crash restart through the real watch gate and contains the runtime', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: false, restart: 'no' }]);
    const result = fixture.run('set -- watch\n' + wagoRuntimeBootScript(fixture.root));
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Runtime crash retry limit reached');
    expect(fixture.read('docker.log')).not.toContain('start attraccess-wago');
    expect(fixture.containers()[0]).toMatchObject({ running: false, restart: 'no' });
    expect(existsSync(join(fixture.root, 'etc/attraccess-wago/runtime-enabled'))).toBe(true);
  });

  it('reapplies narrow permissions on reboot and starts only after the gate succeeds', () => {
    expect(prepare().status).toBe(0);
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: false, restart: 'no' }]);
    fixture.file('owners.json', '{}');
    const r = fixture.run(wagoRuntimeBootScript(fixture.root) + '\n', '');
    // Invoke it as init would: the action must be start.
    expect(r.status).not.toBe(0);
    const boot = fixture.run('set -- start\n' + wagoRuntimeBootScript(fixture.root));
    expect(boot.status).toBe(0);
    expect(fixture.containers()[0].running).toBe(true);
  });

  it('does not stop another active transaction when the boot hook cannot obtain its lock', () => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
    expect(fixture.run('set -- start\n' + wagoRuntimeBootScript(fixture.root), 'locked').status).not.toBe(0);
    expect(fixture.containers()[0].running).toBe(true);
  });

  it.each(['start', 'stop'])('preserves a competing transaction during the %s lock handoff', (action) => {
    fixture.file('etc/attraccess-wago/runtime-enabled', '');
    fixture.setContainers([{ id: 'new', name: 'attraccess-wago', running: true, restart: 'no' }]);
    const result = fixture.run(`set -- ${action}\n` + wagoRuntimeBootScript(fixture.root), 'lock-handoff');
    expect(result.status).toBe(75);
    expect(fixture.containers()[0].running).toBe(true);
    expect(existsSync(join(fixture.root, 'etc/attraccess-wago/runtime-enabled'))).toBe(true);
  });

  it.each(['active-plc', 'wrong-policy', 'permission-failure', 'missing-register'])(
    'blocks runtime boot for %s even if run-parts proceeds',
    (failure) => {
      expect(prepare().status).toBe(0);
      fixture.file('etc/attraccess-wago/runtime-enabled', '');
      fixture.setContainers([
        {
          id: 'new',
          name: 'attraccess-wago',
          running: false,
          restart: failure === 'wrong-policy' ? 'unless-stopped' : 'no',
        },
      ]);
      if (failure === 'active-plc') fixture.file('plc', 'running');
      if (failure === 'missing-register') rmSync(join(fixture.root, WAGO_DOUT));
      expect(
        fixture.run(
          'set -- start\n' + wagoRuntimeBootScript(fixture.root),
          failure === 'permission-failure' ? 'chown-failed' : '',
        ).status,
      ).not.toBe(0);
      expect(fixture.containers()[0].running).toBe(false);
    },
  );

  {
    it('emits UID, capabilities, host networking and only two contracted register mounts', () => {
      const args = wagoHardwareDeploymentDockerArgs();
      expect(args).toContain('--user 10001:10001 --cap-drop ALL --security-opt no-new-privileges --network host');
      expect(args).toContain('dst=/run/attraccess-wago/io/din,readonly');
      expect(args).toContain('dst=/run/attraccess-wago/io/dout');
      expect(args).not.toMatch(/--privileged|docker.sock|--user 0/);
      // The only device is the 751-9402's coprocessor shared memory, passed only when preflight selected it.
      expect(args.match(/--device/g)).toHaveLength(1);
      expect(args).toContain(
        '${wago_onboard_shm:+--env WAGO_ONBOARD_IO=shared-memory --device "$root/dev/ONBOARD_IO:/run/attraccess-wago/io/onboard:rw"}',
      );
      // Optional status LED mounts only expand when preflight found the files.
      expect(args).toContain(
        '${wago_led_green:+--mount "type=bind,src=$wago_led_green,dst=/run/attraccess-wago/io/led-run-green"}',
      );
    });
  }

  it('grants present RUN LED files best-effort and tolerates their absence', () => {
    fixture.file(WAGO_RUN_LEDS.green.slice(1), '0', 0o644);
    expect(prepare().status).toBe(0);
    expect(statSync(join(fixture.root, WAGO_RUN_LEDS.green)).mode & 0o777).toBe(0o600);
    expect(existsSync(join(fixture.root, WAGO_RUN_LEDS.red))).toBe(false);
  });
});

import { chmodSync, existsSync, lstatSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CC100_DIGITAL_PROFILE_ID } from '../../shared/hardware-profile';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { WAGO_DIN, WAGO_DOUT } from '../host/hardware-deployment';
import { prepareScript } from '../setup/prepare-script';

describe('published runtime boot hook (isolated FW31 fixture)', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const config = 'etc/attraccess-wago';
  const hook = 'etc/rc.d/S99_zz_attraccess_wago';
  const exists = (path: string) => existsSync(join(fixture.root, path));

  beforeEach(() => {
    fixture = fw31ShellFixture();
    fixture.file(
      'bin/df',
      '#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfixture 999999 0 999999 0%% /\\n"\n',
      0o700,
    );
  });
  afterEach(() => fixture.dispose());

  it('publishes a previously absent boot hook that reapplies IO ownership and checks each boot', () => {
    rmSync(join(fixture.root, hook));
    expect(exists(hook)).toBe(false);
    expect(fixture.run(prepareScript(CC100_DIGITAL_PROFILE_ID, fixture.root)).status).toBe(0);
    const installed = lstatSync(join(fixture.root, hook));
    expect(installed.isFile()).toBe(true);
    expect(installed.nlink).toBe(1);
    expect(installed.mode & 0o777).toBe(0o700);

    // Execute the published file, including its shebang and self-invocation,
    // just as init would. Never regenerate a boot script in this test.
    const boot = () => fixture.run('"$FIXTURE_ROOT/etc/rc.d/S99_zz_attraccess_wago" start');
    fixture.setContainers([{ id: 'new-id', name: 'attraccess-wago', running: false, restart: 'no' }]);
    fixture.file(config + '/runtime-enabled', '');
    fixture.file('owners.json', '{}');
    chmodSync(join(fixture.root, WAGO_DIN), 0o444);
    chmodSync(join(fixture.root, WAGO_DOUT), 0o666);
    expect(boot().status).toBe(0);
    expect(fixture.containers()[0].running).toBe(true);
    expect(JSON.parse(fixture.read('owners.json'))).toMatchObject({
      [WAGO_DIN]: '10001:10001',
      [WAGO_DOUT]: '10001:10001',
    });
    expect(statSync(join(fixture.root, WAGO_DIN)).mode & 0o777).toBe(0o400);
    expect(statSync(join(fixture.root, WAGO_DOUT)).mode & 0o777).toBe(0o600);
    expect(fixture.read(WAGO_DOUT)).toBe('2');

    fixture.setContainers([{ id: 'new-id', name: 'attraccess-wago', running: false, restart: 'no' }]);
    fixture.file('plc', 'running');
    const beforeRejectedBoots = fixture.read('docker.log');
    const plcBoot = boot();
    expect(plcBoot.status).not.toBe(0);
    expect(plcBoot.stderr).toContain('codesys-active');
    // Enablement is durable operator intent: a rejected boot contains the
    // runtime but never silently disables it.
    expect(exists(config + '/runtime-enabled')).toBe(true);

    fixture.file('plc', 'stopped');
    rmSync(join(fixture.root, WAGO_DOUT));
    const missingIoBoot = boot();
    expect(missingIoBoot.status).toBe(1);
    expect(fixture.read('docker.log').slice(beforeRejectedBoots.length)).not.toMatch(/^start /m);
    expect(fixture.containers()[0]).toMatchObject({ running: false, restart: 'no' });
    expect(exists(config + '/runtime-enabled')).toBe(true);
  }, 240000);
});

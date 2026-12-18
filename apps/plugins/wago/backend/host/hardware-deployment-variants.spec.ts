import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cc100DeviceTrees } from '../fixtures/fw31-identity';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { wagoCommissioningPreparationScript } from './commissioning-preparation';
import { wagoFw31IdentityCheck } from './firmware-identity';
import { parseWagoHardwareDeploymentReport, wagoHardwareDeploymentReportScript } from './hardware-deployment';

describe('on-device identity gate for the other supported CC100 variants (isolated FW31 fixture)', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  const token = 'b'.repeat(32);
  beforeEach(() => {
    fixture = fw31ShellFixture();
  });
  afterEach(() => fixture.dispose());

  const useDeviceTree = (model: keyof typeof cc100DeviceTrees) => {
    fixture.file('sys/firmware/devicetree/base/model', cc100DeviceTrees[model].model);
    fixture.file('sys/firmware/devicetree/base/compatible', cc100DeviceTrees[model].compatible);
  };

  it('accepts a 751-9403 FW31 device tree in the identity check, the report and the preparation', () => {
    useDeviceTree('751-9403');
    const identity = fixture.run(`root=${fixture.root}; ${wagoFw31IdentityCheck(true)}`);
    expect(identity.stderr).toBe('');
    expect(identity.status).toBe(0);

    const report = fixture.run(wagoHardwareDeploymentReportScript(fixture.root));
    expect(report.status).toBe(0);
    expect(parseWagoHardwareDeploymentReport(report.stdout)).toMatchObject({
      platform: 'supported',
      hardware: 'accessible',
    });

    const prepared = fixture.run(wagoCommissioningPreparationScript(token, fixture.root));
    expect(prepared.stderr).not.toContain('unsupported-firmware');
    expect(prepared.status).toBe(0);
    expect(existsSync(join(fixture.root, 'etc/attraccess-wago/docker-provision'))).toBe(true);
  });

  it('still refuses the 751-9402 device tree in the identity check', () => {
    useDeviceTree('751-9402');
    expect(fixture.run(`root=${fixture.root}; ${wagoFw31IdentityCheck(true)}`).status).not.toBe(0);
  });
});

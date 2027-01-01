import { cc100DeviceTrees } from '../fixtures/fw31-identity';
import { fw31ShellFixture } from '../fixtures/fw31-shell-fixture';
import { prepareScript } from '../setup/prepare-script';
import { CC100_DIGITAL_PROFILE_ID } from '../../shared/hardware-profile';
import { wagoCc100IdentityCheck } from './firmware-identity';

describe('on-device identity gate for the other supported CC100 variants (isolated FW31 fixture)', () => {
  let fixture: ReturnType<typeof fw31ShellFixture>;
  beforeEach(() => {
    fixture = fw31ShellFixture();
  });
  afterEach(() => fixture.dispose());

  const useDeviceTree = (model: keyof typeof cc100DeviceTrees) => {
    fixture.file('sys/firmware/devicetree/base/model', cc100DeviceTrees[model].model);
    fixture.file('sys/firmware/devicetree/base/compatible', cc100DeviceTrees[model].compatible);
  };

  it('accepts a 751-9403 FW31 device tree in the identity check and the preparation', () => {
    useDeviceTree('751-9403');
    const identity = fixture.run(`root=${fixture.root}; ${wagoCc100IdentityCheck(true)}`);
    expect(identity.stderr).toBe('');
    expect(identity.status).toBe(0);

    const prepared = fixture.run(prepareScript(CC100_DIGITAL_PROFILE_ID, fixture.root));
    expect(prepared.stderr).not.toContain('unsupported-firmware');
    expect(prepared.status).toBe(0);
  });

  it('accepts the 751-9402 device tree in the identity check', () => {
    useDeviceTree('751-9402');
    expect(fixture.run(`root=${fixture.root}; ${wagoCc100IdentityCheck(true)}`).status).toBe(0);
  });
});

import { LicenseRefusalCode } from '@attraccess/application-models';
import { LicenseError } from '../../license/license.service';
import { ReaderLicenseDisconnect } from './reader-license-disconnect';

describe('ReaderLicenseDisconnect', () => {
  const setup = () => {
    const license = { verifyLicense: jest.fn() };
    const anonymous = { readerId: null, terminate: jest.fn() };
    const websockets = {
      sockets: new Map<string, unknown>([
        ['a', { readerId: 3, terminate: jest.fn() }],
        ['b', anonymous],
      ]),
    };
    const gateway = { disconnectReader: jest.fn() };
    const pairing = { closeConnections: jest.fn() };
    const legacy = { closeConnections: jest.fn() };
    const service = new ReaderLicenseDisconnect(
      license as never,
      websockets as never,
      gateway as never,
      pairing as never,
      legacy as never,
    );
    return { service, license, anonymous, gateway, pairing, legacy };
  };

  it('keeps readers connected while the module is available', async () => {
    const { service, gateway, pairing } = setup();
    await service.onLicenseChanged();
    expect(gateway.disconnectReader).not.toHaveBeenCalled();
    expect(pairing.closeConnections).not.toHaveBeenCalled();
  });

  it.each([LicenseRefusalCode.ModuleDisabled, LicenseRefusalCode.NotValid])(
    'ends every connection when the module goes missing (%s)',
    async (code) => {
      const { service, license, anonymous, gateway, pairing, legacy } = setup();
      license.verifyLicense.mockRejectedValue(new LicenseError('missing', code));
      await service.onLicenseChanged();
      expect(gateway.disconnectReader).toHaveBeenCalledWith(3);
      expect(anonymous.terminate).toHaveBeenCalled();
      expect(pairing.closeConnections).toHaveBeenCalled();
      expect(legacy.closeConnections).toHaveBeenCalled();
    },
  );

  it('disconnects nobody when the license cannot be checked', async () => {
    const { service, license, gateway } = setup();
    license.verifyLicense.mockRejectedValue(new Error('database down'));
    await expect(service.onLicenseChanged()).rejects.toThrow('database down');
    expect(gateway.disconnectReader).not.toHaveBeenCalled();
  });
});

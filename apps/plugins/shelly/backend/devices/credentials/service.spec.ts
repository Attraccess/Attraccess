import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyUnauthorizedError } from '../../communication/http-client';
import type { ShellyDevice } from '../registry/storage';
import { DeviceCredentialsService } from './service';

/** Reversible stand-in for the host's AES-GCM secrets. */
const secrets = {
  encrypt: jest.fn((plain: string) => `enc(${plain})`),
  decrypt: jest.fn((cipher: string) => {
    const match = /^enc\((.*)\)$/.exec(cipher);
    if (!match) throw new Error('bad tag');
    return match[1];
  }),
};

const registry = {
  findAdminPassword: jest.fn(),
  markAdminPasswordRejected: jest.fn(),
  updateAuthState: jest.fn(),
  saveAdminPassword: jest.fn(),
};
const deviceApi = { verifyAdminPassword: jest.fn() };

const device = (overrides: Partial<ShellyDevice> = {}) =>
  ({
    id: 7,
    ipAddress: '192.0.2.7',
    generation: 2,
    authState: 'required',
    adminPasswordState: 'stored',
    ...overrides,
  }) as ShellyDevice;

let service: DeviceCredentialsService;

beforeEach(() => {
  jest.clearAllMocks();
  service = new DeviceCredentialsService(
    { secrets } as unknown as PluginContext,
    registry as never,
    deviceApi as never,
  );
});

describe('DeviceCredentialsService.encrypt', () => {
  it('returns the ciphertext with the admin username after a round trip', () => {
    expect(service.encrypt('s3cret')).toEqual({ encrypted: 'enc(s3cret)', username: 'admin' });
    expect(secrets.decrypt).toHaveBeenCalledWith('enc(s3cret)');
  });

  it.each([
    ['returns the plaintext', () => secrets.encrypt.mockReturnValueOnce('s3cret')],
    ['does not round-trip', () => secrets.decrypt.mockReturnValueOnce('other')],
    [
      'throws',
      () =>
        secrets.encrypt.mockImplementationOnce(() => {
          throw new Error('MANAGE_SECRETS missing for s3cret');
        }),
    ],
  ])('refuses to store when the host %s, without quoting the password', (_label, arrange) => {
    arrange();
    let error: unknown;
    try {
      service.encrypt('s3cret');
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InternalServerErrorException);
    expect(String((error as Error).message)).not.toContain('s3cret');
  });
});

describe('DeviceCredentialsService credentials lookup', () => {
  const run = (d: ShellyDevice) => {
    const call = jest.fn().mockResolvedValue('ok');
    return { call, result: service.withCredentials(d, call) };
  };

  it('sends nothing to a device without auth', async () => {
    const { call, result } = run(device({ authState: 'none' }));
    await expect(result).resolves.toBe('ok');
    expect(call).toHaveBeenCalledWith({});
    expect(registry.findAdminPassword).not.toHaveBeenCalled();
  });

  it('decrypts the stored password of a protected device', async () => {
    registry.findAdminPassword.mockResolvedValue({ encrypted: 'enc(pw)', username: 'admin' });
    const { call, result } = run(device());
    await expect(result).resolves.toBe('ok');
    expect(call).toHaveBeenCalledWith({ username: 'admin', currentPassword: 'pw' });
  });

  it.each([
    ['missing', 'No admin password is stored'],
    ['rejected', 'rejected the stored admin password'],
  ] as const)('answers 409 for a %s password without contacting the device', async (state, message) => {
    registry.findAdminPassword.mockResolvedValue(null);
    const { call, result } = run(device({ adminPasswordState: state }));
    await expect(result).rejects.toBeInstanceOf(ConflictException);
    await expect(result).rejects.toThrow(message);
    expect(call).not.toHaveBeenCalled();
  });

  it('marks an undecryptable password rejected (rotated server secret) instead of failing with a 500', async () => {
    registry.findAdminPassword.mockResolvedValue({ encrypted: 'garbage', username: 'admin' });
    const { call, result } = run(device());
    await expect(result).rejects.toBeInstanceOf(ConflictException);
    await expect(result).rejects.toThrow('can no longer be decrypted');
    expect(registry.markAdminPasswordRejected).toHaveBeenCalledWith(7, 'garbage');
    expect(call).not.toHaveBeenCalled();
  });
});

describe('DeviceCredentialsService.withCredentials', () => {
  beforeEach(() => registry.findAdminPassword.mockResolvedValue({ encrypted: 'enc(pw)', username: 'admin' }));

  it('passes the stored credentials to the call', async () => {
    const call = jest.fn().mockResolvedValue('ok');
    await expect(service.withCredentials(device(), call)).resolves.toBe('ok');
    expect(call).toHaveBeenCalledWith({ username: 'admin', currentPassword: 'pw' });
  });

  it('marks the stored password rejected when the device answers 401 to it', async () => {
    const call = jest.fn().mockRejectedValue(new ShellyUnauthorizedError('http://192.0.2.7/rpc/x', true));
    await expect(service.withCredentials(device(), call)).rejects.toThrow('rejected the stored admin password');
    // Only the ciphertext this call sent: a password stored meanwhile is not wiped.
    expect(registry.markAdminPasswordRejected).toHaveBeenCalledWith(7, 'enc(pw)');
  });

  it('gives callDevice one target with address, generation and the stored credentials', async () => {
    const call = jest.fn().mockResolvedValue('ok');
    await expect(service.callDevice(device() as ShellyDevice & { generation: number }, call)).resolves.toBe('ok');
    expect(call).toHaveBeenCalledWith({
      ipAddress: '192.0.2.7',
      generation: 2,
      username: 'admin',
      currentPassword: 'pw',
    });
  });

  it('marks a device protected when it answers 401 to a call without credentials', async () => {
    const call = jest.fn().mockRejectedValue(new ShellyUnauthorizedError('http://192.0.2.7/rpc/x', false));
    await expect(service.withCredentials(device({ authState: 'none' }), call)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(registry.updateAuthState).toHaveBeenCalledWith(7, 'required');
    expect(registry.markAdminPasswordRejected).not.toHaveBeenCalled();
  });

  it('passes other device errors through untouched', async () => {
    const failure = new Error('connect ETIMEDOUT');
    await expect(service.withCredentials(device(), jest.fn().mockRejectedValue(failure))).rejects.toBe(failure);
    expect(registry.markAdminPasswordRejected).not.toHaveBeenCalled();
  });
});

describe('DeviceCredentialsService.verify', () => {
  const target = { ipAddress: '192.0.2.7', generation: 2 };

  it('returns the encrypted password once the device accepted it', async () => {
    deviceApi.verifyAdminPassword.mockResolvedValue('verified');
    await expect(service.verify(target, 'pw')).resolves.toEqual({ encrypted: 'enc(pw)', username: 'admin' });
    expect(deviceApi.verifyAdminPassword).toHaveBeenCalledWith({ ...target, username: 'admin', currentPassword: 'pw' });
  });

  it('reports a device that did not ask for the password', async () => {
    deviceApi.verifyAdminPassword.mockResolvedValue('not-required');
    await expect(service.verify(target, 'pw')).resolves.toBe('not-required');
  });

  it('answers 400 for a wrong password and 502 for an unreachable device', async () => {
    deviceApi.verifyAdminPassword.mockRejectedValueOnce(new ShellyUnauthorizedError('http://192.0.2.7/x', true));
    await expect(service.verify(target, 'wrong')).rejects.toBeInstanceOf(BadRequestException);
    deviceApi.verifyAdminPassword.mockRejectedValueOnce(new Error('connect EHOSTUNREACH'));
    await expect(service.verify(target, 'pw')).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('never contacts the device when the password cannot be encrypted', async () => {
    secrets.encrypt.mockReturnValueOnce('');
    await expect(service.verify(target, 'pw')).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(deviceApi.verifyAdminPassword).not.toHaveBeenCalled();
  });

  it('stores through the registry', async () => {
    await service.store(7, { encrypted: 'enc(pw)', username: 'admin' });
    expect(registry.saveAdminPassword).toHaveBeenCalledWith(7, { encrypted: 'enc(pw)', username: 'admin' });
  });
});

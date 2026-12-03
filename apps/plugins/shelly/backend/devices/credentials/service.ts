// The device admin password Attraccess stores per device (encrypted with the host's `context.secrets`, which needs the
// MANAGE_SECRETS permission). Every authenticated device call takes its credentials from here, so the password is
// entered once, verified against the device, and never sent by the browser again.
import { BadRequestException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyDeviceApiService } from '../../communication/device-api.service';
import { ShellyUnauthorizedError, type DeviceCredentials } from '../../communication/http-client';
import { AdminPasswordUnavailableException, toDeviceCommunicationException } from '../device-errors';
import { DeviceRegistryService, type StoredAdminPassword } from '../registry/service';
import type { ShellyDevice } from '../registry/storage';

// The host hands each plugin its PluginContext under this token. Recreate it locally (do not import the value) so the
// artifact has no runtime dependency on the SDK: Symbol.for() resolves against the process-global registry.
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/** Shelly's fixed admin user. There is no UI for another one; the column exists for a future Gen1 username. */
export const ADMIN_USERNAME = 'admin';

interface DeviceTarget {
  ipAddress: string;
  generation: number;
}

@Injectable()
export class DeviceCredentialsService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(ShellyDeviceApiService) private readonly deviceApi: ShellyDeviceApiService,
  ) {}

  /** Encrypts a password and checks that the ciphertext decrypts back to it before anything is stored. */
  encrypt(password: string): StoredAdminPassword {
    let encrypted: string | undefined;
    try {
      encrypted = this.context.secrets.encrypt(password);
      if (encrypted && encrypted !== password && this.context.secrets.decrypt(encrypted) === password) {
        return { encrypted, username: ADMIN_USERNAME };
      }
    } catch {
      // Reported below without the underlying message, which could quote the input.
    }
    throw new InternalServerErrorException('The admin password could not be encrypted.');
  }

  /**
   * Credentials for a call to the device: none when the device has no auth, the stored password when it does.
   * Throws AdminPasswordUnavailableException (409) when a protected device has no usable stored password; one that
   * cannot be decrypted any more is marked rejected, so the admin is asked to store it again.
   */
  async credentialsFor(device: ShellyDevice): Promise<DeviceCredentials> {
    if (device.authState !== 'required') return {};
    const stored = await this.registry.findAdminPassword(device.id);
    if (!stored) {
      throw new AdminPasswordUnavailableException(device.adminPasswordState === 'rejected' ? 'rejected' : 'missing');
    }
    try {
      return { username: stored.username, currentPassword: this.context.secrets.decrypt(stored.encrypted) };
    } catch {
      await this.registry.markAdminPasswordRejected(device.id);
      throw new AdminPasswordUnavailableException('undecryptable');
    }
  }

  /**
   * Runs a device call with the stored credentials. A 401 to the stored password marks it rejected; a 401 to a call
   * without one means the device turned auth on, so it is marked as protected. Both end in a 409 that names the fix.
   */
  async withCredentials<T>(device: ShellyDevice, call: (credentials: DeviceCredentials) => Promise<T>): Promise<T> {
    const credentials = await this.credentialsFor(device);
    try {
      return await call(credentials);
    } catch (err) {
      if (!(err instanceof ShellyUnauthorizedError)) throw err;
      if (err.credentialsSent) {
        await this.registry.markAdminPasswordRejected(device.id);
        throw new AdminPasswordUnavailableException('rejected');
      }
      await this.registry.updateAuthState(device.id, 'required');
      throw new AdminPasswordUnavailableException('missing');
    }
  }

  /**
   * Checks a password against the device. Returns it encrypted when the device accepted it, or `not-required` when
   * the device has no auth. A wrong password is a 400, an unreachable device a 502; nothing is stored either way.
   */
  async verify(target: DeviceTarget, password: string): Promise<StoredAdminPassword | 'not-required'> {
    // Encrypt first: a host that cannot encrypt must fail before the device is contacted.
    const encrypted = this.encrypt(password);
    try {
      const check = await this.deviceApi.verifyAdminPassword({
        ...target,
        username: ADMIN_USERNAME,
        currentPassword: password,
      });
      return check === 'verified' ? encrypted : 'not-required';
    } catch (err) {
      if (err instanceof ShellyUnauthorizedError) {
        throw new BadRequestException('The device rejected this admin password.');
      }
      throw toDeviceCommunicationException(err);
    }
  }

  /** Stores an already verified (or just set) password for a device. */
  async store(deviceId: number, password: StoredAdminPassword): Promise<void> {
    await this.registry.saveAdminPassword(deviceId, password);
  }
}

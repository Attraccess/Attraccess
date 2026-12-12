// Live device calls for status/config and admin credentials. Transport (timeouts,
// Basic/Digest auth replay) lives in ShellyHttpClient.
import { Inject, Injectable } from '@nestjs/common';
import { sha256, ShellyHttpClient, type DeviceCredentials, type ShellyRequestOptions } from './http-client';

export type { DeviceCredentials } from './http-client';

interface DeviceTarget {
  ipAddress: string;
  generation: number;
}

export interface ShellyDeviceInfo {
  generation: number;
  status: unknown;
  config: unknown;
  fetchedAt: string;
}

/** Device info plus whether the protected config read was challenged (server-side only, not part of the API). */
export type ShellyDeviceInfoRead = ShellyDeviceInfo & { authChallenged: boolean };

/**
 * Outcome of checking an admin password against the device:
 * - `verified`     — the device challenged the request and accepted the password.
 * - `not-required` — the device answered without asking for credentials, so it has no auth enabled.
 * A wrong password throws `ShellyUnauthorizedError`.
 */
export type AdminPasswordCheck = 'verified' | 'not-required';

export interface SetAdminPasswordInput extends DeviceTarget, DeviceCredentials {
  password: string;
}

@Injectable()
export class ShellyDeviceApiService {
  // esbuild does not emit decorator metadata, so Nest cannot infer constructor
  // types for injection — always inject by an explicit token.
  constructor(@Inject(ShellyHttpClient) private readonly http: ShellyHttpClient) {}

  /**
   * Status and config. The config read (Gen1 `/settings`, Gen2+ `Shelly.GetConfig`) is protected whenever auth is on,
   * so `authChallenged` tells whether the device still asks for a password.
   */
  async getDeviceInfo(target: DeviceTarget & DeviceCredentials): Promise<ShellyDeviceInfoRead> {
    const [status, config] = await Promise.all(
      target.generation === 1
        ? [
            this.http.getJson(`http://${target.ipAddress}/status`, target),
            this.http.getJsonWithAuthInfo(`http://${target.ipAddress}/settings`, target),
          ]
        : [
            this.http.getJson(`http://${target.ipAddress}/rpc/Shelly.GetStatus`, target),
            this.http.getJsonWithAuthInfo(`http://${target.ipAddress}/rpc/Shelly.GetConfig`, target),
          ],
    );

    return {
      generation: target.generation,
      status,
      config: config.json,
      fetchedAt: new Date().toISOString(),
      authChallenged: config.authenticated,
    };
  }

  /** The device's status read alone (Gen1 `/status`, Gen2+ `Shelly.GetStatus`): which components it has now. */
  getStatus(target: DeviceTarget & DeviceCredentials, options: ShellyRequestOptions = {}): Promise<unknown> {
    const path = target.generation === 1 ? '/status' : '/rpc/Shelly.GetStatus';
    return this.http.getJson(`http://${target.ipAddress}${path}`, target, options);
  }

  /**
   * Checks a password with one read that is protected whenever auth is on (Gen1 `/settings`, Gen2+
   * `Shelly.GetConfig`; the `/shelly` and `Shelly.GetDeviceInfo` reads stay open and prove nothing).
   */
  async verifyAdminPassword(target: DeviceTarget & DeviceCredentials): Promise<AdminPasswordCheck> {
    const url =
      target.generation === 1
        ? `http://${target.ipAddress}/settings`
        : `http://${target.ipAddress}/rpc/Shelly.GetConfig`;
    const { authenticated } = await this.http.getJsonWithAuthInfo(url, target);
    return authenticated ? 'verified' : 'not-required';
  }

  async setAdminPassword(input: SetAdminPasswordInput): Promise<void> {
    const username = input.username?.trim() || 'admin';
    if (input.generation === 1) {
      const url = new URL(`http://${input.ipAddress}/settings/login`);
      url.searchParams.set('enabled', '1');
      url.searchParams.set('username', username);
      url.searchParams.set('password', input.password);
      await this.http.getJson(url.toString(), input);
      return;
    }

    const info = (await this.http.getJson(`http://${input.ipAddress}/shelly`, input)) as { id?: string };
    const realm = info.id?.trim();
    if (!realm) {
      throw new Error('Shelly.SetAuth requires the device id from GET /shelly');
    }

    await this.http.postJson(
      `http://${input.ipAddress}/rpc/Shelly.SetAuth`,
      {
        user: username,
        realm,
        ha1: sha256(`${username}:${realm}:${input.password}`),
      },
      input,
    );
  }
}

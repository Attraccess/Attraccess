import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { LicenseServerSyncService } from './license-server-sync.service';
import { LicenseServerSetupStatusDto } from './license-server-setup.dto';

/** "Check again" contacts the license server at most this often, for all callers of this API node together. */
export const SETUP_CHECK_SPACING_MS = 10_000;

/** The license server during the first-time setup: without a sign-in, and only while no account exists. */
@Injectable()
export class LicenseServerSetupService {
  private lastCheckAt = -Infinity;
  private checking = false;

  constructor(
    private readonly sync: LicenseServerSyncService,
    private readonly settings: SettingsService,
  ) {}

  async getStatus(): Promise<LicenseServerSetupStatusDto> {
    await this.assertSetupAvailable();
    return this.publicStatus();
  }

  /** Asks the license server for a license now. A request too soon after the last one only gets the current state. */
  async check(): Promise<LicenseServerSetupStatusDto> {
    await this.assertSetupAvailable();
    if (this.checking || Date.now() - this.lastCheckAt < SETUP_CHECK_SPACING_MS) return this.publicStatus();
    this.checking = true;
    this.lastCheckAt = Date.now();
    try {
      await this.sync.syncNow();
    } catch (error) {
      // No API node syncs yet (just started): the state says so.
      if (!(error instanceof ServiceUnavailableException)) throw error;
    } finally {
      this.checking = false;
    }
    return this.publicStatus();
  }

  private async publicStatus(): Promise<LicenseServerSetupStatusDto> {
    const { enabled, instanceId, connection, lastErrorCode } = await this.sync.getStatus();
    // Every retry of a failed registration is stored as "registering" until it times out: still unreachable for the
    // person who waits, until there is an Instance ID. A server that answered `unauthorized` is reachable.
    const isFailedRetry =
      connection === 'registering' && !instanceId && lastErrorCode !== null && lastErrorCode !== 'unauthorized';
    // An instance that registered before the server was switched off keeps its ID, but no license can arrive for it.
    return { enabled, instanceId: enabled ? instanceId : null, connection: isFailedRetry ? 'unreachable' : connection };
  }

  private async assertSetupAvailable(): Promise<void> {
    if (!(await this.settings.isFirstTimeSetupAvailable())) {
      throw new ForbiddenException('First-time setup is no longer available');
    }
  }
}

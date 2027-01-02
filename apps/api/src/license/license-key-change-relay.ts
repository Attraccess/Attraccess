import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { ClusterService } from '../cluster/cluster.service';
import { LICENSE_KEY_CHANGED_EVENT, type LicenseKeyChangeOrigin } from '../settings/constants';
import { SettingsService } from '../settings/settings.service';

export const LICENSE_KEY_CHANGED_MESSAGE = 'license.keys-changed';

/**
 * Tells the other API nodes when license keys (manual or managed) or module switches were stored here: each of them
 * drops what it cached of them and emits {@link LICENSE_KEY_CHANGED_EVENT} itself (origin `remote`), so its plugin license gates, its SCADA feeds and
 * its expiry timer follow at once instead of at its next restart. A relayed change is never relayed again, and an expiry
 * is not relayed at all: every node notices it on its own.
 */
@Injectable()
export class LicenseKeyChangeRelay implements OnModuleInit {
  constructor(
    private readonly events: EventEmitter2,
    private readonly settings: SettingsService,
    @Optional() private readonly cluster?: ClusterService,
  ) {}

  onModuleInit(): void {
    if (!this.cluster?.enabled) return;
    this.cluster.bus.on(LICENSE_KEY_CHANGED_MESSAGE, () => {
      this.settings.forgetCachedLicenseKeys();
      const origin: LicenseKeyChangeOrigin = 'remote';
      this.events.emit(LICENSE_KEY_CHANGED_EVENT, origin);
    });
  }

  @OnEvent(LICENSE_KEY_CHANGED_EVENT)
  onLicenseKeyChanged(origin: LicenseKeyChangeOrigin = 'stored'): void {
    if (origin !== 'stored' || !this.cluster?.enabled) return;
    void this.cluster.bus.broadcast(LICENSE_KEY_CHANGED_MESSAGE, {});
  }
}

// How a Shelly is observed, by its generation. The waits are a service of their own so that tests can shorten them.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { ShellySessionService } from '../communication/session.service';
import { DeviceCredentialsService } from '../devices/credentials/service';
import type { IdentifiedDevice } from '../devices/registry/service';
import type { DeviceWatcher, WatcherContext, WatcherEvents } from '../watch/device-watcher';
import { Gen1Watcher, POLL_INTERVAL_MS } from '../watch/gen1-watcher';
import { Gen2Watcher, HEARTBEAT_MS, RETRY_MIN_MS, type Gen2Timing } from '../watch/gen2-watcher';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

@Injectable()
export class ShellyWatcherFactory {
  pollMs = POLL_INTERVAL_MS;
  timing: Gen2Timing = { heartbeatMs: HEARTBEAT_MS, retryMinMs: RETRY_MIN_MS };

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellySessionService) private readonly sessions: ShellySessionService,
    @Inject(ShellyDeviceApiService) private readonly deviceApi: ShellyDeviceApiService,
  ) {}

  create(device: IdentifiedDevice, events: WatcherEvents): DeviceWatcher {
    const context: WatcherContext = {
      device,
      credentials: this.credentials,
      events,
      log: (message) => this.context.logger.warn?.(message),
    };
    return device.generation === 1
      ? new Gen1Watcher(context, this.sessions, this.deviceApi, this.pollMs)
      : new Gen2Watcher(context, this.sessions, this.timing);
  }
}

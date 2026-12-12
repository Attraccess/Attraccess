// The Shelly read state node: one value, asked of the device at that moment. What the watcher last heard is never used, so
// a session is billed from what the counter says now.
import { Inject, Injectable } from '@nestjs/common';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { ShellyNetworkError, ShellyUnauthorizedError } from '../communication/http-client';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { AdminPasswordUnavailableException } from '../devices/device-errors';
import { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import { noReading, readingOf, type Reading, type UnavailableReason } from './reading';
import { targetOf, type Config } from './state-config';

/** As long as the Matter read node waits for its device. */
export const READ_TIMEOUT_MS = 5000;

/** The device answered, but not with a status: an HTTP error, or something that is not JSON. */
class DeviceAnswerError extends Error {}

/** Why the device gave no status; null for a failure that is not about the device. */
function unavailableReason(error: unknown): UnavailableReason | null {
  if (error instanceof ShellyNetworkError) return error.timedOut ? 'timeout' : 'device_unreachable';
  if (error instanceof AdminPasswordUnavailableException) {
    return error.problem === 'missing' ? 'password_missing' : 'password_rejected';
  }
  return error instanceof DeviceAnswerError ? 'device_error' : null;
}

@Injectable()
export class ShellyStateReadService {
  constructor(
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellyDeviceApiService) private readonly deviceApi: ShellyDeviceApiService,
  ) {}

  /** Throws when the node is not configured or its device is not in the registry any more. */
  async read(config: Config): Promise<Reading> {
    const target = targetOf(config);
    if (!target) throw new Error('The Shelly read state node is not configured.');
    const device = await this.registry.findById(target.deviceId);
    if (!device) throw new Error(`Shelly device ${target.deviceId} no longer exists in the registry.`);
    if (device.generation === null) return noReading(device, target, 'generation_unknown');
    const known = { ...device, generation: device.generation };
    try {
      const status = await this.statusOf(known);
      return readingOf(known, target, { status, observedAt: new Date().toISOString(), source: 'device_read' });
    } catch (error) {
      const reason = unavailableReason(error);
      if (!reason) throw error;
      return noReading(device, target, reason);
    }
  }

  private statusOf(device: ShellyDevice & { generation: number }): Promise<unknown> {
    return this.credentials.callDevice(device, async (target) => {
      try {
        return await this.deviceApi.getStatus(target, { timeoutMs: READ_TIMEOUT_MS });
      } catch (error) {
        if (error instanceof ShellyNetworkError || error instanceof ShellyUnauthorizedError) throw error;
        throw new DeviceAnswerError(String(error), { cause: error });
      }
    });
  }
}

// Deletes the uploaded pictures of devices that were deleted on their provider's own page, such as a WAGO controller or
// a Matter device: Attraccess is only told that something changed.
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { DEVICE_PICTURE_STORE, type DevicePictureStore } from './device-picture-store.port';
import { DevicePictureService } from './device-picture.service';

/** Changes often come together, and a provider that has just come back may still be finding its devices. */
export const CLEANUP_DELAY_MS = 60_000;

@Injectable()
export class DeviceUploadCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeviceUploadCleanupService.name);
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private stopListening: () => void = () => undefined;

  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly pictures: DevicePictureService,
    @Inject(DEVICE_PICTURE_STORE) private readonly store: DevicePictureStore,
  ) {}

  onModuleInit(): void {
    this.stopListening = this.registry.onChange(({ kind, key }) => {
      // One that has just come back gets the whole time again.
      if (kind === 'ready') this.forget(key);
      if (kind === 'changed' || kind === 'ready') this.later(key);
    });
  }

  onModuleDestroy(): void {
    this.stopListening();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private forget(provider: string): void {
    clearTimeout(this.timers.get(provider));
    this.timers.delete(provider);
  }

  private later(provider: string): void {
    if (this.timers.has(provider)) return;
    const timer = setTimeout(() => {
      this.timers.delete(provider);
      void this.cleanUp(provider).catch((error) =>
        this.logger.warn(`The uploaded pictures of "${provider}" could not be checked: ${error}`),
      );
    }, CLEANUP_DELAY_MS);
    timer.unref();
    this.timers.set(provider, timer);
  }

  /**
   * Deletes an upload only when the provider is ready and says that the device no longer exists. One that is missing,
   * disabled or does not answer throws, and its uploads stay.
   */
  async cleanUp(provider: string): Promise<void> {
    for (const { deviceId } of await this.store.uploadsOf(provider)) {
      if (!this.registry.get(provider)?.ready) return;
      const device = await this.registry.describe(provider, deviceId);
      if (device === null) await this.pictures.removeUpload({ provider, deviceId });
    }
  }
}

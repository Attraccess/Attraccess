import type {
  DeviceActionRequest,
  DeviceActionResult,
  DeviceDescription,
  DeviceObservation,
  DeviceObserver,
  DevicePictureRequest,
  DeviceProvider,
  DeviceReading,
  DeviceProviderRegistration,
  DeviceText,
  PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PLUGIN_CONTEXT } from '../controllers/model';
import { CC100_PICTURE, CC100_PRODUCT } from './cc100-picture';
import { WagoService } from '../controllers/service';
import { ControllerObservation, type ObservedController } from './controller-observation';
import { WagoControllersDirectory, controllerIdOf } from './controllers-directory';
import { executeDeviceCommand } from './device-command';
import { controllerHealth } from './health';
import { WagoLiveState } from './live/live-state.service';
import { channelReading, sampleCategory } from './readings';

/** Values and controllers go stale with time alone, so they are looked at now and then. */
const LOOK_EVERY_MS = 1_000;
const LICENSE_MODULE = 'wago';

const NOT_LICENSED: DeviceText = {
  en: 'The license does not include the WAGO module.',
  de: 'Die Lizenz enthält das WAGO-Modul nicht.',
};
const NOT_CONNECTED: DeviceText = {
  en: 'The MQTT server of the WAGO controllers cannot be reached.',
  de: 'Der MQTT-Server der WAGO-Controller ist nicht erreichbar.',
};

/** Offers the claimed controllers to Attraccess as devices, with their Logical Channels as parts. */
@Injectable()
export class WagoDeviceProvider implements DeviceProvider, OnModuleInit, OnModuleDestroy {
  readonly name = 'WAGO';
  private registration: DeviceProviderRegistration | null = null;
  private readonly observations = new Map<ControllerObservation, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopListening: (() => void) | null = null;
  private roster = '';

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoLiveState) private readonly live: WagoLiveState,
    @Inject(WagoControllersDirectory) private readonly directory: WagoControllersDirectory,
  ) {}

  async onModuleInit(): Promise<void> {
    this.registration = this.context.devices.register(this);
    this.roster = this.live.roster;
    this.stopListening = this.live.onChange(({ controllerId, fault }) => {
      if (controllerId === null) return this.controllersChanged();
      for (const [observation, observed] of this.observations) {
        if (observed !== controllerId) continue;
        if (fault) observation.fault(fault);
        else observation.update();
      }
    });
    this.timer = setInterval(() => {
      for (const observation of this.observations.keys()) observation.update();
    }, LOOK_EVERY_MS);
    this.timer.unref?.();
    await this.checkReady();
  }

  onModuleDestroy(): void {
    this.stopListening?.();
    if (this.timer) clearInterval(this.timer);
    this.registration?.unregister();
    this.observations.clear();
  }

  list(): Promise<DeviceDescription[]> {
    return this.directory.list();
  }

  async picture({ kind, key }: DevicePictureRequest): Promise<Uint8Array | null> {
    return kind === 'product' && key === CC100_PRODUCT ? Buffer.from(CC100_PICTURE, 'base64') : null;
  }

  describe(deviceId: string): Promise<DeviceDescription | null> {
    return this.directory.describe(deviceId);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const controllerId = controllerIdOf(deviceId) ?? 0;
    const controller: ObservedController = {
      describe: () => this.directory.describe(deviceId),
      health: () => controllerHealth(controllerId, this.live, this.wago),
      read: (part, state, device) => this.reading(controllerId, part, state, device),
      failed: (error) =>
        this.context.logger.warn(`Could not read WAGO controller ${deviceId} for flows: ${String(error)}`),
    };
    const observation = new ControllerObservation(controller, observer, (released) => {
      this.observations.delete(released);
    });
    this.observations.set(observation, controllerId);
    return observation;
  }

  execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    return executeDeviceCommand(this.wago, request);
  }

  private reading(controllerId: number, part: string, state: string, device: DeviceDescription): DeviceReading {
    const sample = this.live.read({ controllerId, channelId: part, category: sampleCategory(state) });
    const definition = device.parts.find(({ key }) => key === part)?.states.find(({ key }) => key === state);
    return channelReading(sample, sample && this.live.freshness(sample), {
      unit: definition?.unit ?? null,
      disabled: this.live.isDisabled(controllerId, part),
    });
  }

  /** Also called by the periodic refresh, which mostly finds nothing new, and when an MQTT server fails or is back. */
  private controllersChanged(): void {
    const isNew = this.roster !== this.live.roster;
    this.roster = this.live.roster;
    for (const observation of this.observations.keys()) {
      if (isNew) observation.reload();
      else {
        observation.retry();
        observation.update();
      }
    }
    if (isNew) this.registration?.changed();
    void this.checkReady();
  }

  private async checkReady(): Promise<void> {
    const licensed = (await this.context.license?.hasModule(LICENSE_MODULE)) ?? true;
    if (!licensed) this.registration?.setReady(false, NOT_LICENSED);
    else if (!this.live.subscribed) this.registration?.setReady(false, NOT_CONNECTED);
    else this.registration?.setReady(true);
  }
}

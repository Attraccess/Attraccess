import type { DeviceDescription, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { loadLatestAppliedRevisions } from '../configuration/latest-applied';
import { PLUGIN_CONTEXT } from '../controllers/model';
import { WagoService } from '../controllers/service';
import { WagoDiagnosticsService } from '../diagnostics/service';
import { openWagoStorage, type WagoConfigurationRevisionRow, type WagoControllerRow } from '../storage';
import { controllerAttention } from './attention';
import { describeController, partsOf } from './description';
import { controllerHealth } from './health';
import { WagoLiveState } from './live/live-state.service';

/** The controller a device ID names; null when no controller could have that ID. */
export function controllerIdOf(deviceId: string): number | null {
  const id = /^[1-9]\d*$/.test(deviceId) ? Number(deviceId) : NaN;
  return Number.isSafeInteger(id) ? id : null;
}

/** The claimed controllers, described as devices. */
@Injectable()
export class WagoControllersDirectory {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoLiveState) private readonly live: WagoLiveState,
    @Inject(WagoDiagnosticsService) private readonly diagnostics: WagoDiagnosticsService,
  ) {}

  async list(): Promise<DeviceDescription[]> {
    const controllers = await openWagoStorage(this.context).controllers.find({
      where: { trustState: 'claimed' },
      orderBy: [{ field: 'name' }, { field: 'id' }],
    });
    return this.describeAll(controllers);
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const id = controllerIdOf(deviceId);
    const controller = id === null ? null : await openWagoStorage(this.context).controllers.get(id);
    if (controller?.trustState !== 'claimed') return null;
    return (await this.describeAll([controller]))[0];
  }

  private async describeAll(controllers: readonly WagoControllerRow[]): Promise<DeviceDescription[]> {
    const revisions = new Map(
      (
        await loadLatestAppliedRevisions(
          openWagoStorage(this.context).configurationRevisions,
          controllers.map(({ id }) => id),
        )
      ).map((revision) => [revision.controllerId, revision]),
    );
    return Promise.all(
      controllers.map(async (controller) => {
        const revision = revisions.get(controller.id) ?? null;
        const health = controllerHealth(controller.id, this.live, this.wago);
        return describeController(controller, revision, health, await this.attentionFor(controller.id, revision));
      }),
    );
  }

  /** A hint that cannot be worked out must not hide the device. */
  private async attentionFor(controllerId: number, revision: WagoConfigurationRevisionRow | null) {
    try {
      return controllerAttention(await this.diagnostics.get(controllerId), partsOf(revision));
    } catch (error) {
      this.context.logger.warn(`Could not check WAGO controller ${controllerId} for problems: ${String(error)}`);
      return [];
    }
  }
}

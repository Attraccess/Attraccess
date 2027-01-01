import { LicenseService } from '../../license/license.service';
import { isMaintenanceLicensed } from './maintenance-license';
import { Inject, Injectable, Optional, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CronTimer } from '../../metrics/instrumentation/cron/cron.helper';
import { ResourceMaintenanceStartedEvent } from './events/resource-maintenance-started.event';
import { RESOURCE_MAINTENANCE_STORE, type ResourceMaintenanceStore } from './maintenance-store.port';

/**
 * An upcoming maintenance becomes active when its start time passes, with no event of its own. Every minute this
 * finds the unfinished maintenances that started since the previous run and raises
 * {@link ResourceMaintenanceStartedEvent} for their resources, so readers and the SCADA feed show it within a minute.
 *
 * Every API instance runs it for what it serves itself (its readers, its SCADA runners); nothing goes over the
 * cluster bus, so no instance pushes twice. Starts while the API was down are covered by the readers' reconnect and
 * the SCADA reconcile. There is no end boundary: an expected end never changes a maintenance's state.
 */
@Injectable()
export class MaintenanceStartWatcherService {
  private readonly logger = new Logger(MaintenanceStartWatcherService.name);
  private lastTick = new Date();
  private running = false;

  constructor(
    @Inject(RESOURCE_MAINTENANCE_STORE) private readonly store: ResourceMaintenanceStore,
    @Inject(EventEmitter2) private readonly eventEmitter: EventEmitter2,
    private readonly cronTimer: CronTimer,
    @Optional() private readonly license?: LicenseService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.cronTimer.time('maintenance_start_watch', () => this.tick(new Date()));
    } catch (error) {
      this.logger.error(`Maintenance start watch failed: ${(error as Error).message}`, (error as Error).stack);
    } finally {
      this.running = false;
    }
  }

  /** Raises the event for maintenances that started in (previous tick, now]; a failed read is retried next run. */
  async tick(now: Date): Promise<void> {
    const resourceIds = await this.store.resourceIdsStartedBetween(this.lastTick, now);
    this.lastTick = now;
    if (resourceIds.length === 0 || (this.license && !(await isMaintenanceLicensed(this.license)))) return;
    this.logger.debug({ resourceIds }, 'Maintenances started');
    this.eventEmitter.emit(
      ResourceMaintenanceStartedEvent.EVENT_NAME,
      new ResourceMaintenanceStartedEvent(resourceIds),
    );
  }
}

import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { remoteEvent } from './reader-event-relay';
import { AttractapGateway } from './websocket.gateway';
import { ReaderDeletedEvent, ReaderTimeZoneChangedEvent, ReaderUpdatedEvent } from '../events';
import {
  ResourceSessionStartedEvent,
  ResourceUsageProjectReassignedEvent,
  ResourceUsageProjectSwitchedEvent,
  ResourceUsageSessionExtendedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../../resources/usage/events/resource-usage.events';
import { ResourceChangedEvent } from '../../resources/events/resource-changed.event';
import { ResourceMaintenanceChangedEvent } from '../../resources/maintenances/events/resource-maintenance-changed.event';
import { ResourceMaintenanceStartedEvent } from '../../resources/maintenances/events/resource-maintenance-started.event';
import { ResourceMaintenanceRequestCreatedEvent } from '../../resources/maintenances/events/maintenance-request-created.event';
import { ResourceMaintenanceRequestResolvedEvent } from '../../resources/maintenances/events/maintenance-request-resolved.event';
import { ResourceFlowChangedEvent } from '../../resources/flows/events/resource-flow-changed.event';
import { ResourceHealthChangedEvent } from '../../resources/health/events/resource-health-changed.event';
import { ResourceHealthReasonChangedEvent } from '../../resources/health/events/resource-health-reason-changed.event';
import { ResourceIntroducerChangedEvent } from '../../resources/introducers/events/resource-introducer-changed.event';
import { ResourceGroupIntroducerChangedEvent } from '../../resources/groups/introducers/events/resource-group-introducer-changed.event';
import { ResourceGroupIntroductionChangedEvent } from '../../resources/groups/introductions/events/resource-group-introduction-changed.event';
import { ResourceGroupsService } from '../../resources/groups/resourceGroups.service';
import { ResourceGroupNotFoundException } from '../../resources/groups/errors/groupNotFound.error';

export const HEALTH_REASON_LIST_INTERVAL_MS = 5_000;

@Injectable()
export class WebSocketEventService {
  private readonly logger = new Logger(WebSocketEventService.name);

  /** Resources whose changed health reason was sent within the interval; true when it changed again since. */
  private readonly healthReasonLists = new Map<number, boolean>();

  @Inject(AttractapGateway)
  private readonly attractapGateway: AttractapGateway;

  @Inject(ResourceGroupsService)
  private readonly resourceGroupsService: ResourceGroupsService;

  @OnEvent(ReaderUpdatedEvent.EVENT_NAME)
  @OnEvent(remoteEvent(ReaderUpdatedEvent.EVENT_NAME))
  public async onReaderUpdated(event: ReaderUpdatedEvent) {
    this.logger.debug('Got reader updated event');
    this.attractapGateway.sendResourceList(event.reader.id);
  }

  /** Session start times in the list carry the reader zone's offsets, so a new zone needs a new list. */
  @OnEvent(ReaderTimeZoneChangedEvent.EVENT_NAME)
  public async onReaderTimeZoneChanged(event: ReaderTimeZoneChangedEvent) {
    await this.attractapGateway.sendResourceList(event.readerId).catch((error) => {
      this.logger.error(`Could not resend the resource list of reader ${event.readerId}: ${(error as Error).message}`);
    });
  }

  @OnEvent(ReaderDeletedEvent.EVENT_NAME)
  @OnEvent(remoteEvent(ReaderDeletedEvent.EVENT_NAME))
  public async onReaderDeleted(event: ReaderDeletedEvent) {
    this.logger.debug('Got reader deleted event');
    this.attractapGateway.disconnectReader(event.readerId);
  }

  @OnEvent(ResourceSessionStartedEvent.EVENT_NAME)
  public async onResourceUsage(event: ResourceSessionStartedEvent) {
    this.logger.debug('Got resource usage started event');
    this.attractapGateway.sendResourceListToReadersWithResources([event.usage.resource.id]);
  }

  @OnEvent(ResourceUsageSessionEndedEvent.EVENT_NAME)
  public async onResourceUsageEnded(event: ResourceUsageSessionEndedEvent) {
    this.attractapGateway.sendResourceListToReadersWithResources([event.usage.resourceId]);
  }

  /** The reader shows the remaining time, so an extension (from the web or another reader) needs a new list. */
  @OnEvent(ResourceUsageSessionExtendedEvent.EVENT_NAME)
  public async onResourceUsageExtended(event: ResourceUsageSessionExtendedEvent) {
    this.attractapGateway.sendResourceListToReadersWithResources([event.usage.resourceId]);
  }

  /** The running session has a new id and project. */
  @OnEvent(ResourceUsageProjectSwitchedEvent.EVENT_NAME)
  public async onResourceUsageProjectSwitched(event: ResourceUsageProjectSwitchedEvent) {
    this.attractapGateway.sendResourceListToReadersWithResources([event.resourceId]);
  }

  /** A running or ended session shows another project. Readers only show a running one; the re-send is cheap. */
  @OnEvent(ResourceUsageProjectReassignedEvent.EVENT_NAME)
  public async onResourceUsageProjectReassigned(event: ResourceUsageProjectReassignedEvent) {
    this.attractapGateway.sendResourceListToReadersWithResources([event.resourceId]);
  }

  @OnEvent(ResourceUsageSessionTakenOverEvent.EVENT_NAME)
  public async onResourceUsageTakenOver(event: ResourceUsageSessionTakenOverEvent) {
    this.logger.debug('Got resource usage ended event');
    this.attractapGateway.sendResourceListToReadersWithResources([event.resource.id]);
  }

  @OnEvent(ResourceChangedEvent.EVENT_NAME)
  @OnEvent(ResourceFlowChangedEvent.EVENT_NAME)
  public async onResourceChanged(event: ResourceChangedEvent) {
    this.attractapGateway.sendResourceListToReadersWithResources([event.resourceId]);
  }

  @OnEvent(ResourceMaintenanceChangedEvent.EVENT_NAME)
  public async onResourceMaintenanceChanged(event: ResourceMaintenanceChangedEvent) {
    this.logger.debug({ resourceId: event.resourceId }, 'Got resource maintenance changed event');
    this.attractapGateway.sendResourceListToReadersWithResources([event.resourceId]);
  }

  /** Every instance raises this for itself, so only its own readers are told. */
  @OnEvent(ResourceMaintenanceStartedEvent.EVENT_NAME)
  public onResourceMaintenanceStarted(event: ResourceMaintenanceStartedEvent) {
    this.logger.debug({ resourceIds: event.resourceIds }, 'Got resource maintenance started event');
    this.attractapGateway.sendResourceListToLocalReadersWithResources(event.resourceIds);
  }

  /** Maintainers at a reader see the number of open problem reports. */
  @OnEvent(ResourceMaintenanceRequestCreatedEvent.EVENT_NAME)
  @OnEvent(ResourceMaintenanceRequestResolvedEvent.EVENT_NAME)
  public onMaintenanceRequestsChanged(event: { resourceId: number }) {
    this.attractapGateway.sendResourceListToReadersWithResources([event.resourceId]);
  }

  /**
   * The status stays, but the reader shows the reason. A reason may hold a live value ("81.3 °C") that changes with
   * every report, so a resource gets at most one list per interval: the first at once, the latest at its end.
   */
  @OnEvent(ResourceHealthReasonChangedEvent.EVENT_NAME)
  public onResourceHealthReasonChanged({ resourceId }: ResourceHealthReasonChangedEvent) {
    if (this.healthReasonLists.has(resourceId)) {
      this.healthReasonLists.set(resourceId, true);
      return;
    }
    this.healthReasonLists.set(resourceId, false);
    this.attractapGateway.sendResourceListToReadersWithResources([resourceId]);
    setTimeout(() => {
      const changedAgain = this.healthReasonLists.get(resourceId);
      this.healthReasonLists.delete(resourceId);
      if (changedAgain) this.onResourceHealthReasonChanged(new ResourceHealthReasonChangedEvent(resourceId));
    }, HEALTH_REASON_LIST_INTERVAL_MS).unref();
  }

  @OnEvent(ResourceHealthChangedEvent.EVENT_NAME)
  public async onResourceHealthChanged(event: ResourceHealthChangedEvent) {
    this.logger.debug({ resourceId: event.resourceId }, 'Got resource health changed event');
    this.attractapGateway.sendResourceListToReadersWithResources([event.resourceId]);
  }

  @OnEvent(ResourceIntroducerChangedEvent.EVENT_NAME)
  public async onResourceIntroducerChanged(event: ResourceIntroducerChangedEvent) {
    await this.attractapGateway.sendResourceListToReadersWithResources([event.resourceId]);
  }

  @OnEvent(ResourceGroupIntroducerChangedEvent.EVENT_NAME)
  public async onResourceGroupIntroducerChanged(event: ResourceGroupIntroducerChangedEvent) {
    await this.refreshResourcesForGroup(event.resourceGroupId);
  }

  @OnEvent(ResourceGroupIntroductionChangedEvent.EVENT_NAME)
  public async onResourceGroupIntroductionChanged(event: ResourceGroupIntroductionChangedEvent) {
    if (event.affectedResourceIds) {
      await this.attractapGateway.sendResourceListToReadersWithResources(event.affectedResourceIds);
      return;
    }

    await this.refreshResourcesForGroup(event.resourceGroupId);
  }

  private async refreshResourcesForGroup(resourceGroupId: number) {
    let group;
    try {
      group = await this.resourceGroupsService.getOne({ id: resourceGroupId }, ['resources']);
    } catch (error) {
      if (error instanceof ResourceGroupNotFoundException) {
        return;
      }
      throw error;
    }
    await this.attractapGateway.sendResourceListToReadersWithResources(group.resources.map((resource) => resource.id));
  }
}

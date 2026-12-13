import { Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Observable, Subject } from 'rxjs';
import { ClusterService } from '../../cluster/cluster.service';
import {
  PLUGIN_START_BLOCKED_CHANGED_EVENT,
  START_BLOCKED_LIVE_EVENT_TYPE,
  type PluginStartBlockedChanged,
} from '../../plugin-system/start-blocked/start-blocked.events';
import { ResourceChangedEvent } from '../events/resource-changed.event';
import { ResourceHealthChangedEvent } from '../health/events/resource-health-changed.event';
import { ResourceMaintenanceChangedEvent } from '../maintenances/events/resource-maintenance-changed.event';
import { ResourceMaintenanceStartedEvent } from '../maintenances/events/resource-maintenance-started.event';
import {
  ResourceSessionStartedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../usage/events/resource-usage.events';

/** What goes over the wire: the machine, what happened and when. Nothing about who or how many. */
export interface ResourceStatusLiveEvent {
  resourceId: number;
  eventType: string;
  timestamp: string;
}

/** The event as it travels inside the API: the session owners are only used to decide who hears it. */
export interface ResourceStatusSignal {
  event: ResourceStatusLiveEvent;
  ownerUserIds: number[];
}

const BUS_TYPE = 'live:resources-status';

/**
 * The status changes of all resources for the `resources-status` live topic, on every API instance: what an instance
 * learns from its own domain events it tells the others over the cluster bus. A maintenance reaching its start time
 * is raised by every instance's own watcher, so it is not passed on.
 */
@Injectable()
export class ResourcesStatusLiveService implements OnModuleDestroy {
  private readonly subject = new Subject<ResourceStatusSignal>();

  constructor(@Optional() private readonly cluster?: ClusterService) {
    cluster?.bus.on(BUS_TYPE, (payload) => this.subject.next(payload as ResourceStatusSignal));
  }

  get signals(): Observable<ResourceStatusSignal> {
    return this.subject.asObservable();
  }

  onModuleDestroy(): void {
    this.subject.complete();
  }

  @OnEvent(ResourceSessionStartedEvent.EVENT_NAME)
  onSessionStarted(event: ResourceSessionStartedEvent): void {
    this.publish(event.usage.resourceId, ResourceSessionStartedEvent.EVENT_NAME, [event.usage.userId]);
  }

  @OnEvent(ResourceUsageSessionEndedEvent.EVENT_NAME)
  onSessionEnded(event: ResourceUsageSessionEndedEvent): void {
    this.publish(event.usage.resourceId, ResourceUsageSessionEndedEvent.EVENT_NAME, [event.usage.userId]);
  }

  @OnEvent(ResourceUsageSessionTakenOverEvent.EVENT_NAME)
  onTakeover(event: ResourceUsageSessionTakenOverEvent): void {
    this.publish(event.resource.id, ResourceUsageSessionTakenOverEvent.EVENT_NAME, [
      event.previousUser?.id,
      event.newUser?.id,
    ]);
  }

  @OnEvent(ResourceHealthChangedEvent.EVENT_NAME)
  onHealthChanged(event: ResourceHealthChangedEvent): void {
    this.publish(event.resourceId, ResourceHealthChangedEvent.EVENT_NAME);
  }

  @OnEvent(ResourceMaintenanceChangedEvent.EVENT_NAME)
  onMaintenanceChanged(event: ResourceMaintenanceChangedEvent): void {
    this.publish(event.resourceId, ResourceMaintenanceChangedEvent.EVENT_NAME);
  }

  /** Raised on every instance by its own watcher: told to this instance's viewers only. */
  @OnEvent(ResourceMaintenanceStartedEvent.EVENT_NAME)
  onMaintenanceStarted(event: ResourceMaintenanceStartedEvent): void {
    for (const resourceId of event.resourceIds) {
      this.publish(resourceId, ResourceMaintenanceStartedEvent.EVENT_NAME, [], false);
    }
  }

  /**
   * Created, edited (for example its parallel session limit) or deleted. Published a turn later: the audience cache
   * drops its answers about this machine on the same event, and the edit (a new supervision mode) may change them.
   */
  @OnEvent(ResourceChangedEvent.EVENT_NAME)
  onResourceChanged(event: ResourceChangedEvent): void {
    setImmediate(() => this.publish(event.resourceId, ResourceChangedEvent.EVENT_NAME));
  }

  @OnEvent(PLUGIN_START_BLOCKED_CHANGED_EVENT)
  onStartBlockedChanged(event: PluginStartBlockedChanged): void {
    this.publish(event.resourceId, START_BLOCKED_LIVE_EVENT_TYPE);
  }

  private publish(
    resourceId: number,
    eventType: string,
    owners: Array<number | null | undefined> = [],
    broadcast = true,
  ): void {
    const signal: ResourceStatusSignal = {
      event: { resourceId, eventType, timestamp: new Date().toISOString() },
      ownerUserIds: owners.filter((id): id is number => typeof id === 'number'),
    };
    this.subject.next(signal);
    if (broadcast && this.cluster?.enabled) void this.cluster.bus.broadcast(BUS_TYPE, signal);
  }
}

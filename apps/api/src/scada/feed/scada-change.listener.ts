import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ReaderDeletedEvent, ReaderUpdatedEvent } from '../../attractap/events';
import { MqttServerChangedEvent } from '../../mqtt/mqtt-server-changed.event';
import { ResourceChangedEvent } from '../../resources/events/resource-changed.event';
import { ResourceDataChangedEvent } from '../../resources/events/resource-data-changed.event';
import { ResourceHealthChangedEvent } from '../../resources/health/events/resource-health-changed.event';
import { ResourceMaintenanceRequestCreatedEvent } from '../../resources/maintenances/events/maintenance-request-created.event';
import { ResourceMaintenanceChangedEvent } from '../../resources/maintenances/events/resource-maintenance-changed.event';
import { ResourceMaintenanceStartedEvent } from '../../resources/maintenances/events/resource-maintenance-started.event';
import { ResourceOperatingStateChangedEvent } from '../../resources/operating-intervals/events/resource-operating-state-changed.event';
import { ResourceReleaseDecisionEvent } from '../../resources/release-decisions/release-decision.event';
import {
  ResourceSessionStartedEvent,
  ResourceUsageProjectReassignedEvent,
  ResourceUsageProjectSwitchedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../../resources/usage/events/resource-usage.events';
import { LICENSE_KEY_CHANGED_EVENT } from '../../settings/constants';
import { ScadaPluginDataChangedEvent } from '../plugin-data/scada-plugin-data-changed.event';
import { SCADA_PLUGIN_DATA_STORE, type ScadaPluginDataStore } from '../plugin-data/scada-plugin-data-store.port';
import { ScadaFeedManager } from './scada-feed.manager';

/** Turns domain events of this instance into changes of the feed. */
@Injectable()
export class ScadaChangeListener {
  private readonly logger = new Logger(ScadaChangeListener.name);

  constructor(
    private readonly feeds: ScadaFeedManager,
    @Inject(SCADA_PLUGIN_DATA_STORE) private readonly pluginData: ScadaPluginDataStore,
  ) {}

  /** A deleted resource takes what plugins published on it along: a resource cannot be restored. */
  @OnEvent(ResourceChangedEvent.EVENT_NAME)
  async onResourceDeleted({ resourceId }: ResourceChangedEvent): Promise<void> {
    try {
      if (!(await this.pluginData.resourceExists(resourceId))) await this.pluginData.deleteAllOfResource(resourceId);
    } catch (error) {
      this.logger.error(`Could not delete the plugin data of resource ${resourceId}: ${(error as Error).message}`);
    }
  }

  /**
   * A deleted MQTT server takes its feed along, and with it what plugins wrote for that feed, which may name
   * people. Nothing could publish those values again, or remove them. A server that is still there (its connection
   * changed or was refreshed) costs one lookup.
   */
  @OnEvent(MqttServerChangedEvent.EVENT_NAME)
  async onServerGone({ serverId }: MqttServerChangedEvent): Promise<void> {
    try {
      await this.pluginData.deleteFeedValuesOfDeletedServer(serverId);
    } catch (error) {
      this.logger.error(`Could not delete the plugin values of deleted SCADA feeds: ${(error as Error).message}`);
    }
  }

  @OnEvent(ResourceSessionStartedEvent.EVENT_NAME)
  onSessionStarted(event: ResourceSessionStartedEvent): void {
    this.resource(event.usage.resourceId);
  }

  @OnEvent(ResourceUsageSessionEndedEvent.EVENT_NAME)
  onSessionEnded(event: ResourceUsageSessionEndedEvent): void {
    this.resource(event.usage.resourceId);
  }

  @OnEvent(ResourceUsageSessionTakenOverEvent.EVENT_NAME)
  onTakeover(event: ResourceUsageSessionTakenOverEvent): void {
    this.resource(event.resource.id);
  }

  @OnEvent(ResourceReleaseDecisionEvent.EVENT_NAME)
  onReleaseDecision(event: ResourceReleaseDecisionEvent): void {
    this.resource(event.decision.resourceId);
  }

  @OnEvent(ResourceChangedEvent.EVENT_NAME)
  @OnEvent(ResourceHealthChangedEvent.EVENT_NAME)
  @OnEvent(ResourceOperatingStateChangedEvent.EVENT_NAME)
  @OnEvent(ResourceMaintenanceChangedEvent.EVENT_NAME)
  @OnEvent(ResourceMaintenanceRequestCreatedEvent.EVENT_NAME)
  // A session continues under another project (switched while running, or reassigned running or ended): no session
  // ends or starts.
  @OnEvent(ResourceUsageProjectSwitchedEvent.EVENT_NAME)
  @OnEvent(ResourceUsageProjectReassignedEvent.EVENT_NAME)
  onResourceEvent(event: { resourceId: number }): void {
    this.resource(event.resourceId);
  }

  /** Every instance's start watcher raises this for itself, so it is not passed on to the others. */
  @OnEvent(ResourceMaintenanceStartedEvent.EVENT_NAME)
  onMaintenanceStarted(event: ResourceMaintenanceStartedEvent): void {
    this.feeds.changedHere({ kind: 'resource', ids: event.resourceIds });
  }

  @OnEvent(ResourceDataChangedEvent.EVENT_NAME)
  onResourceData(event: ResourceDataChangedEvent): void {
    if (event.resourceId === null) this.feeds.changed({ kind: 'all', ids: [] });
    else this.resource(event.resourceId);
  }

  /** A reader's resources may have changed, so which resources it touched before is unknown. */
  @OnEvent(ReaderUpdatedEvent.EVENT_NAME)
  @OnEvent(ReaderDeletedEvent.EVENT_NAME)
  onReaderChanged(): void {
    this.feeds.changed({ kind: 'all', ids: [] });
  }

  @OnEvent(ScadaPluginDataChangedEvent.EVENT_NAME)
  onPluginData(event: ScadaPluginDataChangedEvent): void {
    if (event.everywhere) this.feeds.changed({ kind: 'all', ids: [] });
    else if (event.resourceId === null) this.feeds.changed({ kind: 'plugin-device', ids: [] });
    else this.feeds.changed({ kind: 'resource', ids: [event.resourceId] });
  }

  /** Connection settings changed or the server is gone: the feed's session follows. */
  @OnEvent(MqttServerChangedEvent.EVENT_NAME)
  async onFeedsAffected(): Promise<void> {
    await this.feeds.configChanged();
  }

  /**
   * A new license or a module switch starts or ends the feeds without waiting for the reconcile. A feed that goes on
   * is read again as well: the resources' status follows the maintenance module. Every instance gets this event.
   */
  @OnEvent(LICENSE_KEY_CHANGED_EVENT)
  async onLicenseChanged(): Promise<void> {
    await this.feeds.configChanged();
    this.feeds.changedHere({ kind: 'all', ids: [] });
  }

  private resource(resourceId: number): void {
    this.feeds.changed({ kind: 'resource', ids: [resourceId] });
  }
}

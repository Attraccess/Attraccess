/**
 * Maintenances of a resource reached their start time without any other event: the resource is in maintenance now.
 * Raised on every API instance by its own start watcher, so listeners update only what this instance serves (its
 * readers, its SCADA runners). Unlike {@link ResourceMaintenanceChangedEvent} it fires no flows, plugin events or
 * schedule evaluations: nothing about the maintenance changed, only the time passed its start.
 */
export class ResourceMaintenanceStartedEvent {
  static readonly EVENT_NAME = 'resource.maintenance.started';

  constructor(public readonly resourceIds: number[]) {}
}

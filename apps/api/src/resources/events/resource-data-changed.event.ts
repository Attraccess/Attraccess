import type { EventEmitter2 } from '@nestjs/event-emitter';

/**
 * Data shown about a resource changed, for listeners that do not care what it was: a meter reading or setup, a
 * resolved maintenance request, a health reason (the last two also have their own events). A session's project change, running or ended, has its own event
 * (`ResourceUsageProjectReassignedEvent`). `resourceId` is null when readers changed, which can touch any resource.
 */
export class ResourceDataChangedEvent {
  static readonly EVENT_NAME = 'resource.data.changed';

  constructor(public readonly resourceId: number | null) {}
}

/** Announces changes of a resource's data. Without an emitter (unit tests) nobody listens. */
export const announceResourceData =
  (events?: EventEmitter2) =>
  (resourceId: number): void => {
    events?.emit(ResourceDataChangedEvent.EVENT_NAME, new ResourceDataChangedEvent(resourceId));
  };

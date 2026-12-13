/** A subsystem that was unhealthy before reported another reason. Notifies nobody; only displays follow it. */
export class ResourceHealthReasonChangedEvent {
  static readonly EVENT_NAME = 'resource.health.reason-changed';

  constructor(public readonly resourceId: number) {}
}

/** A maintenance request was converted into a maintenance or dismissed. */
export class ResourceMaintenanceRequestResolvedEvent {
  static readonly EVENT_NAME = 'resource.maintenance-request.resolved';

  constructor(
    public readonly resourceId: number,
    public readonly requestId: number,
  ) {}
}

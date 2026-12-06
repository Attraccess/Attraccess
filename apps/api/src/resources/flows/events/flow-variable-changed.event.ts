import { ResourceFlowVariableScope } from '@attraccess/application-models';

export class ResourceFlowVariableChangedEvent {
  static readonly EVENT_NAME = 'resource.flow.variable.changed';

  constructor(
    public readonly scope: ResourceFlowVariableScope,
    /** The owning resource of a resource-scoped variable; null otherwise. */
    public readonly resourceId: number | null,
    public readonly key: string,
    public readonly previousValue: unknown,
    public readonly newValue: unknown,
    public readonly changedAt: Date,
    public readonly sourceResourceId: number | null,
    /** The global flow whose node made the change, if any. */
    public readonly sourceFlowId: number | null = null,
    /** The owning flow of a flow-scoped variable; null otherwise. */
    public readonly flowId: number | null = null,
    /** The flow whose node made the change (of any kind), null when a user or the API did. */
    public readonly changedByFlowId: number | null = null,
  ) {}
}

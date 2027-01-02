/**
 * Any flow, of a resource or global, was created, saved, switched on or off, or deleted on this instance, or somebody
 * began or ended editing or testing it.
 */
export class FlowDefinitionsChangedEvent {
  static readonly EVENT_NAME = 'flow.definitions.changed';
}

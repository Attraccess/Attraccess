import type { ReleaseDecision } from '@attraccess/application-models';

/**
 * One start or takeover attempt (or door release) reached its final outcome. Emitted exactly once per attempt, after
 * it was counted. It names the user by id only: whoever shows a name applies their own privacy rules.
 */
export class ResourceReleaseDecisionEvent {
  static readonly EVENT_NAME = 'resource.release.decision';

  constructor(public readonly decision: ReleaseDecision) {}
}

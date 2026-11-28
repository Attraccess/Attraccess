import type { StartUsageSessionDto } from '../usage/dtos/startUsageSession.dto';
import { computeStartDeadline, SessionDurationSettings } from '../usage/session-duration/session-duration.rules';

/** The requester gives the duration estimate: a missing or too long one is refused now, not at the approval. */
export function assertEstimateAcceptable(resource: SessionDurationSettings, dto: StartUsageSessionDto): void {
  computeStartDeadline(resource, new Date(), dto.estimatedDurationMinutes, true);
}

import type { ReleaseDenialReason } from '@attraccess/application-models';
import type { ReleaseDecisionService } from '../release-decisions/release-decision.service';
import { releaseDenialReason } from '../release-decisions/release-denial-reason';
import type { StoredSupervisionRequest } from './supervision-store';

/** How long before the deadline a reader's cancel is taken for its own timeout. */
const READER_TIMEOUT_LEAD_MS = 3_000;

/** The release decisions of supervision requests that never reach a start. */
export class SupervisionDecisions {
  constructor(private readonly decisions?: ReleaseDecisionService) {}

  async denied(resourceId: number, requesterId: number, reason: ReleaseDenialReason = 'not_permitted'): Promise<void> {
    await this.decisions?.denied({ resourceId, userId: requesterId, origin: 'supervision' }, reason);
  }

  /** A request nobody approved counts as refused, unless the reader's own start already decided it. */
  unapproved(request: StoredSupervisionRequest): void {
    if (!request.startAttempted) void this.denied(request.resourceId, request.requester.id);
  }

  /**
   * The reader starts its timer before it sends the request, so its timeout arrives shortly before the deadline
   * here: nobody answered, which counts like an expiry. An earlier cancel decides nothing.
   */
  cancelledAtReader(request: StoredSupervisionRequest): void {
    if (Date.now() >= request.expiresAt - READER_TIMEOUT_LEAD_MS) this.unapproved(request);
  }

  /** Runs the checks of a new request; a refusal ends that attempt. */
  async checking<T>(resourceId: number, requesterId: number, checks: () => Promise<T>): Promise<T> {
    try {
      return await checks();
    } catch (error) {
      const reason = releaseDenialReason(error);
      if (reason) await this.denied(resourceId, requesterId, reason === 'other' ? 'not_permitted' : reason);
      throw error;
    }
  }
}

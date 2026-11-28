import { ReleaseOutcome, type ReleaseDecision, type ReleaseOrigin } from '@attraccess/application-models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { RELEASE_DECISION_STORE, type ReleaseDecisionStore } from './release-decision-store.port';
import { ResourceReleaseDecisionEvent } from './release-decision.event';
import { releaseDenialReason } from './release-denial-reason';

export interface ReleaseAttempt {
  resourceId: number;
  userId: number | null;
  origin: ReleaseOrigin;
}

/**
 * Counts how attempts to use a resource ended. Every entry point reports each attempt once, with its final outcome.
 * Counting never fails the attempt itself.
 */
@Injectable()
export class ReleaseDecisionService {
  private readonly logger = new Logger(ReleaseDecisionService.name);

  constructor(
    @Inject(RELEASE_DECISION_STORE) private readonly store: ReleaseDecisionStore,
    private readonly events: EventEmitter2,
  ) {}

  granted(attempt: ReleaseAttempt): Promise<void> {
    return this.record({ ...attempt, outcome: ReleaseOutcome.GRANTED, reason: null, at: new Date() });
  }

  denied(attempt: ReleaseAttempt, reason: ReleaseDecision['reason']): Promise<void> {
    return this.record({ ...attempt, outcome: ReleaseOutcome.DENIED, reason: reason ?? 'other', at: new Date() });
  }

  /** The denial an error stands for; nothing for an error that does not decide the attempt. */
  async refused(attempt: ReleaseAttempt, error: unknown): Promise<void> {
    const reason = releaseDenialReason(error);
    if (reason) await this.denied(attempt, reason);
  }

  /** A deleted resource takes its counters with it. */
  async forgetResource(resourceId: number): Promise<void> {
    try {
      await this.store.deleteForResource(resourceId);
    } catch (error) {
      this.logger.error(`Could not delete the release counters of resource ${resourceId}: ${(error as Error).message}`);
    }
  }

  private async record(decision: ReleaseDecision): Promise<void> {
    try {
      if (!(await this.store.increment(decision))) return;
      this.events.emit(ResourceReleaseDecisionEvent.EVENT_NAME, new ResourceReleaseDecisionEvent(decision));
    } catch (error) {
      this.logger.error(
        `Could not count a release decision for resource ${decision.resourceId}: ${(error as Error).message}`,
      );
    }
  }
}

import { ReleaseOutcome, type ReleaseDecision } from '@attraccess/application-models';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ClusterService } from '../../cluster/cluster.service';
import { UsersService } from '../../users-and-auth/users/users.service';
import { ResourceReleaseDecisionEvent } from '../release-decisions/release-decision.event';
import { ResourceEventsService } from '../sse/resource-events.service';
import { RELEASE_DENIED_LIVE_EVENT_TYPE } from '../usage/authorization/resource-activity-visibility.service';

/** A card a reader refused, as the open pages of the machine receive it (before the viewer's redaction). */
export interface ReleaseDeniedLiveEvent {
  resourceId: number;
  eventType: typeof RELEASE_DENIED_LIVE_EVENT_TYPE;
  reason: string | null;
  origin: string;
  /** Absent for a card nobody owns. */
  userId?: number;
  userName?: string;
  at: string;
}

const BUS_TYPE = 'live:resource-release-denied';

/**
 * Tells the open pages of a machine that a card was refused at its reader. Only denials from a reader count: web, API
 * and supervision attempts are the user's own business. The attempt runs on one instance, which tells the others.
 */
@Injectable()
export class ReleaseDeniedLiveService {
  private readonly logger = new Logger(ReleaseDeniedLiveService.name);

  constructor(
    private readonly events: ResourceEventsService,
    private readonly users: UsersService,
    @Optional() private readonly cluster?: ClusterService,
  ) {
    cluster?.bus.on(BUS_TYPE, (payload) => {
      const event = payload as ReleaseDeniedLiveEvent;
      this.events.publishToResource(event.resourceId, event);
    });
  }

  @OnEvent(ResourceReleaseDecisionEvent.EVENT_NAME)
  async onDecision({ decision }: ResourceReleaseDecisionEvent): Promise<void> {
    if (!isReaderDenial(decision)) return;
    try {
      const event = await this.toEvent(decision);
      this.events.publishToResource(event.resourceId, event);
      if (this.cluster?.enabled) void this.cluster.bus.broadcast(BUS_TYPE, event);
    } catch (error) {
      this.logger.warn(
        `Could not forward a denied card of resource ${decision.resourceId}: ${(error as Error).message}`,
      );
    }
  }

  private async toEvent(decision: ReleaseDecision): Promise<ReleaseDeniedLiveEvent> {
    const user = decision.userId === null ? null : await this.users.findOne({ id: decision.userId });
    const userName = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username : undefined;
    return {
      resourceId: decision.resourceId,
      eventType: RELEASE_DENIED_LIVE_EVENT_TYPE,
      reason: decision.reason,
      origin: decision.origin,
      ...(user && userName ? { userId: user.id, userName } : {}),
      at: decision.at.toISOString(),
    };
  }
}

function isReaderDenial(decision: ReleaseDecision): boolean {
  return (
    decision.outcome === ReleaseOutcome.DENIED && (decision.origin === 'reader' || decision.origin === 'plugin_reader')
  );
}

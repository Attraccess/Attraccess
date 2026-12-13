import { ReleaseOutcome, type ReleaseDecision } from '@attraccess/application-models';
import { Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Observable, Subject } from 'rxjs';
import { ClusterService } from '../../cluster/cluster.service';
import {
  RELEASE_DENIED_LIVE_EVENT_TYPE,
  ResourceReleaseDecisionEvent,
} from '../release-decisions/release-decision.event';

/** What goes over the wire to the card's owner: where, why and when. No name: the receiver is the owner. */
export interface ReleaseDeniedLiveEvent {
  resourceId: number;
  eventType: typeof RELEASE_DENIED_LIVE_EVENT_TYPE;
  reason: string | null;
  origin: string;
  at: string;
}

/** The event as it travels inside the API: the owner only decides who hears it and never goes to the client. */
export interface ReleaseDeniedSignal {
  ownerUserId: number;
  event: ReleaseDeniedLiveEvent;
}

const BUS_TYPE = 'live:release-denied';

/**
 * Tells the person whose card a reader refused, and nobody else (see `ReleaseDeniedLiveTopicsProvider`). Only denials
 * from a reader count: web, API and supervision attempts are shown where the person acted. A card nobody owns reaches
 * no browser. The attempt runs on one instance, which tells the others over the cluster bus.
 */
@Injectable()
export class ReleaseDeniedLiveService implements OnModuleDestroy {
  private readonly subject = new Subject<ReleaseDeniedSignal>();

  constructor(@Optional() private readonly cluster?: ClusterService) {
    cluster?.bus.on(BUS_TYPE, (payload) => {
      const signal = parseSignal(payload);
      if (signal) this.subject.next(signal);
    });
  }

  get signals(): Observable<ReleaseDeniedSignal> {
    return this.subject.asObservable();
  }

  onModuleDestroy(): void {
    this.subject.complete();
  }

  @OnEvent(ResourceReleaseDecisionEvent.EVENT_NAME)
  onDecision({ decision }: ResourceReleaseDecisionEvent): void {
    if (!isReaderDenial(decision) || decision.userId === null) return;
    const signal: ReleaseDeniedSignal = {
      ownerUserId: decision.userId,
      event: {
        resourceId: decision.resourceId,
        eventType: RELEASE_DENIED_LIVE_EVENT_TYPE,
        reason: decision.reason,
        origin: decision.origin,
        at: decision.at.toISOString(),
      },
    };
    this.subject.next(signal);
    if (this.cluster?.enabled) void this.cluster.bus.broadcast(BUS_TYPE, signal);
  }
}

function isReaderDenial(decision: ReleaseDecision): boolean {
  return (
    decision.outcome === ReleaseOutcome.DENIED && (decision.origin === 'reader' || decision.origin === 'plugin_reader')
  );
}

/** A signal from another instance, rebuilt from its known fields: anything else is dropped, never passed on. */
function parseSignal(payload: unknown): ReleaseDeniedSignal | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { ownerUserId, event } = payload as { ownerUserId?: unknown; event?: Partial<ReleaseDeniedLiveEvent> };
  if (typeof ownerUserId !== 'number' || typeof event !== 'object' || event === null) return null;
  const { resourceId, reason, origin, at } = event;
  if (typeof resourceId !== 'number' || typeof origin !== 'string' || typeof at !== 'string') return null;
  return {
    ownerUserId,
    event: {
      resourceId,
      eventType: RELEASE_DENIED_LIVE_EVENT_TYPE,
      reason: typeof reason === 'string' ? reason : null,
      origin,
      at,
    },
  };
}

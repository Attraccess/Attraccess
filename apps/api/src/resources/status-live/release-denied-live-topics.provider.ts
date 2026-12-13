import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { LiveSubscription } from '@attraccess/shared';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { filter, map } from 'rxjs/operators';
import { LiveTopicProvider } from '../../live-updates/live-topic-provider';
import { LiveTopicsService } from '../../live-updates/live-topics.service';
import { ReleaseDeniedLiveService, type ReleaseDeniedLiveEvent } from './release-denied-live.service';

/**
 * `release-denied`: a card a reader refused, for the person whose card it was and for nobody else. It is a user topic
 * and not part of the per-machine stream on purpose: no redaction step can leak it to other viewers, and a person
 * without activity access to the machine still hears their own denial.
 */
@Injectable()
export class ReleaseDeniedLiveTopicsProvider implements LiveTopicProvider, OnModuleInit {
  readonly topics = [{ topic: 'release-denied', scope: 'user' }] as const;

  constructor(
    private readonly registry: LiveTopicsService,
    private readonly live: ReleaseDeniedLiveService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  source(_subscription: LiveSubscription, user: AuthenticatedUser) {
    return this.live.signals.pipe(
      filter(({ ownerUserId }) => ownerUserId === user.id),
      map(({ event }): { data: ReleaseDeniedLiveEvent } => ({ data: event })),
    );
  }
}

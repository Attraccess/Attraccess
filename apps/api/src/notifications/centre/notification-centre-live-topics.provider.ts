import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { LiveSubscription } from '@attraccess/shared';
import { Injectable, OnApplicationShutdown, OnModuleInit, Optional } from '@nestjs/common';
import { defer } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { ClusterService } from '../../cluster/cluster.service';
import { ClusterUserSubjects } from '../../live-updates/cluster-user-subjects';
import { LiveTopicProvider } from '../../live-updates/live-topic-provider';
import { LiveTopicsService } from '../../live-updates/live-topics.service';
import type { NotificationCentreLiveEvent } from './notification-centre-live.event';

/**
 * `notification-centre`: a signal to each of the user's tabs, on every API instance, that their notification centre
 * or their system alerts changed. Tabs fetch again; the polling of the bell and the banner covers a lost signal.
 */
@Injectable()
export class NotificationCentreLiveTopicsProvider implements LiveTopicProvider, OnModuleInit, OnApplicationShutdown {
  readonly topics = [{ topic: 'notification-centre', scope: 'user' }] as const;
  private readonly subjects: ClusterUserSubjects<NotificationCentreLiveEvent>;

  constructor(
    private readonly registry: LiveTopicsService,
    @Optional() cluster?: ClusterService,
  ) {
    this.subjects = new ClusterUserSubjects<NotificationCentreLiveEvent>('notification-centre', cluster);
  }

  onModuleInit(): void {
    this.registry.register(this);
  }

  onApplicationShutdown(): void {
    this.subjects.completeAll();
  }

  emit(userIds: Iterable<number>, event: NotificationCentreLiveEvent): void {
    for (const userId of new Set(userIds)) this.subjects.emit(userId, event);
  }

  source(_subscription: LiveSubscription, user: AuthenticatedUser) {
    return defer(() => this.subjects.subject(user.id).asObservable()).pipe(
      finalize(() => this.subjects.deleteIfUnobserved(user.id)),
    );
  }
}

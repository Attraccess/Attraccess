import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { LiveSubscription } from '@attraccess/shared';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { concatMap, filter } from 'rxjs/operators';
import { LiveTopicProvider } from '../../live-updates/live-topic-provider';
import { LiveTopicsService } from '../../live-updates/live-topics.service';
import { ResourcesStatusAudienceService } from './resources-status-audience.service';
import { ResourcesStatusLiveService, type ResourceStatusLiveEvent } from './resources-status-live.service';

/** `resources-status`: that a machine's status changed, for every machine the viewer may see activity on. */
@Injectable()
export class ResourcesStatusLiveTopicsProvider implements LiveTopicProvider, OnModuleInit {
  readonly topics = [{ topic: 'resources-status', scope: 'user' }] as const;

  constructor(
    private readonly registry: LiveTopicsService,
    private readonly live: ResourcesStatusLiveService,
    private readonly audience: ResourcesStatusAudienceService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  source(_subscription: LiveSubscription, user: AuthenticatedUser) {
    return this.live.signals.pipe(
      concatMap(async ({ event, ownerUserIds }): Promise<{ data: ResourceStatusLiveEvent } | null> => {
        // The viewer's own session always counts, like on the per-machine stream: its end may hide the machine.
        const heard = ownerUserIds.includes(user.id) || (await this.audience.allowed(user, event.resourceId));
        return heard ? { data: event } : null;
      }),
      filter((event): event is { data: ResourceStatusLiveEvent } => event !== null),
    );
  }
}

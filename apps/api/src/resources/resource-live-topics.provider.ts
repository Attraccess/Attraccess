import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { LiveSubscription, liveSubscriptionKey } from '@attraccess/shared';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { defer } from 'rxjs';
import { concatMap, finalize } from 'rxjs/operators';
import { RESOURCE_STORE, type ResourceStore } from './resource-store.port';
import { LiveTopicProvider } from '../live-updates/live-topic-provider';
import { LiveTopicsService } from '../live-updates/live-topics.service';
import { ResourceEventsService } from './sse/resource-events.service';
import { FlowLogRecorderService } from './flows/logs/flow-log-recorder.service';
import { withFlowName } from './flows/logs/flow-log-query';
import { ResourceFlowsService } from './flows/resource-flows.service';
import { ResourceActivityVisibilityService } from './usage/authorization/resource-activity-visibility.service';
import { ResourceListVisibilityService } from './visibility/resource-list-visibility.service';

@Injectable()
export class ResourceLiveTopicsProvider implements LiveTopicProvider, OnModuleInit {
  readonly topics = [
    { topic: 'resource', scope: 'resource' },
    { topic: 'flow-logs', scope: 'resource' },
  ] as const;

  constructor(
    private readonly registry: LiveTopicsService,
    @Inject(RESOURCE_STORE) private readonly resources: ResourceStore,
    private readonly resourceEvents: ResourceEventsService,
    private readonly flowLogs: FlowLogRecorderService,
    private readonly flows: ResourceFlowsService,
    private readonly activityVisibility: ResourceActivityVisibilityService,
    private readonly listVisibility: ResourceListVisibilityService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async authorize(
    subscriptions: readonly LiveSubscription[],
    user: AuthenticatedUser,
  ): Promise<ReadonlyMap<string, string>> {
    // Both resource topics share one lookup per set/renewal, even for overlapping IDs.
    const ids = [...new Set(subscriptions.map((subscription) => subscription.resourceId as number))];
    // A machine the viewer may not see is answered like one that does not exist (ATT-843).
    const existingIds = new Set(await this.listVisibility.filterVisible(user, await this.resources.existingIds(ids)));
    const rejected = new Map<string, string>();
    const access = await this.activityVisibility.resolveMany(user, [...existingIds]);
    for (const subscription of subscriptions) {
      if (subscription.topic === 'flow-logs' && !user.effectivePermissions?.has('resources.update')) {
        rejected.set(liveSubscriptionKey(subscription), 'Resource update permission required');
      } else if (!existingIds.has(subscription.resourceId)) {
        rejected.set(liveSubscriptionKey(subscription), 'Resource not found');
      } else if (
        subscription.topic === 'resource' &&
        !(await this.activityVisibility.canFollowLive(
          user,
          subscription.resourceId,
          access.get(subscription.resourceId),
        ))
      ) {
        rejected.set(liveSubscriptionKey(subscription), 'Activity on this resource is not visible');
      }
    }
    return rejected;
  }

  async source(subscription: LiveSubscription, user: AuthenticatedUser) {
    if (subscription.topic === 'resource') {
      // `authorize` refused hidden viewers; each event is checked again so later changes apply to open subscriptions.
      const resourceId = subscription.resourceId;
      const stream = await this.resourceEvents.subscribeResource(resourceId);
      // The list rule is applied first, activity visibility on what remains.
      const visible = this.listVisibility.followVisible(stream, user, resourceId);
      return this.activityVisibility.viewLiveStream(visible, user, resourceId);
    }
    if (subscription.topic === 'flow-logs') {
      const owner = { resourceId: subscription.resourceId };
      let names = new Map<number, string>();
      return defer(() => this.flowLogs.subjectFor(owner).asObservable()).pipe(
        concatMap(async (event) => {
          if ('keepalive' in event.data) return event;
          // A flow created or renamed since the subscription opened: read the names again.
          if (!names.has(event.data.flowId)) names = await this.flows.flowNames(subscription.resourceId);
          return { data: withFlowName(event.data, names) };
        }),
        finalize(() => this.flowLogs.releaseSubject(owner)),
      );
    }
    throw new Error('Unsupported resource topic');
  }
}

// Notifies maintainers and admins when a resource health state transitions; a problem only after its grace period
// FEATURE: Resource health monitoring system for subsystem-level status tracking
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ResourceHealthStatus, type NotificationRecipient } from '@attraccess/application-models';
import { ResourceHealthChangedEvent } from './events/resource-health-changed.event';
import { NotificationDispatchService } from '../../notifications/notification-dispatch.service';
import { NotificationCategory } from '../../notifications/notification-types';
import { RbacService } from '../../users-and-auth/rbac/rbac.service';
import {
  RESOURCE_HEALTH_STORE,
  RESOURCE_RECIPIENT_STORE,
  type NotifiedResource,
  type ResourceHealthStore,
  type ResourceRecipientStore,
} from './resource-health-store.port';
import { createTranslator } from '../../i18n/translate';
import * as en from './resource-health-notification.en.json';
import * as de from './resource-health-notification.de.json';

const t = createTranslator({ en, de });

interface PendingNotification {
  /** Identifies the report that scheduled it, so an outdated callback does nothing. */
  token: symbol;
  /** The resource with the grace period that applies to this report. */
  resource: Promise<NotifiedResource | null>;
  /** Unset while the resource is being read. */
  timer?: NodeJS.Timeout;
}

/**
 * Recoveries are notified immediately, problems after the resource's grace period. Pending problems live in
 * memory: a restart drops them, and with several API instances only the one that got the report knows them.
 */
@Injectable()
export class ResourceHealthNotificationListener implements OnModuleDestroy {
  private readonly logger = new Logger(ResourceHealthNotificationListener.name);
  private readonly pending = new Map<string, PendingNotification>();

  constructor(
    @Inject(RESOURCE_RECIPIENT_STORE)
    private readonly recipientStore: ResourceRecipientStore,
    @Inject(RESOURCE_HEALTH_STORE)
    private readonly healthStore: ResourceHealthStore,
    private readonly notifications: NotificationDispatchService,
    private readonly rbacService: RbacService,
  ) {}

  @OnEvent(ResourceHealthChangedEvent.EVENT_NAME)
  async handleHealthChanged(event: ResourceHealthChangedEvent): Promise<void> {
    if (event.previousStatus === null && event.status === ResourceHealthStatus.HEALTHY) {
      return;
    }

    const key = `${event.resourceId}:${event.identifier}`;
    // Taken over before the first await: events are handled in the order they happened.
    const superseded = this.cancel(key);

    try {
      if (event.status === ResourceHealthStatus.UNHEALTHY) {
        await this.notifyAfterGracePeriod(key, event);
        return;
      }
      // A problem that is still waiting was never notified, so neither is its recovery.
      const waiting = await superseded?.resource.catch((): null => null);
      if (!waiting?.healthNotificationGracePeriodSeconds) {
        await this.notify(event);
      }
    } catch (error) {
      this.logFailure(event.resourceId, error);
    }
  }

  onModuleDestroy(): void {
    for (const key of [...this.pending.keys()]) {
      this.cancel(key);
    }
  }

  private cancel(key: string): PendingNotification | undefined {
    const entry = this.pending.get(key);
    clearTimeout(entry?.timer);
    this.pending.delete(key);
    return entry;
  }

  private async notifyAfterGracePeriod(key: string, event: ResourceHealthChangedEvent): Promise<void> {
    // Registered before the resource is read, so a recovery arriving meanwhile finds it.
    const entry: PendingNotification = {
      token: Symbol(key),
      resource: this.recipientStore.findResource(event.resourceId),
    };
    this.pending.set(key, entry);
    const isCurrent = () => this.pending.get(key)?.token === entry.token;
    const forget = () => isCurrent() && this.pending.delete(key);

    const resource = await entry.resource.catch((error) => {
      forget();
      throw error;
    });
    const graceSeconds = resource?.healthNotificationGracePeriodSeconds ?? 0;
    if (graceSeconds <= 0) {
      forget();
      await this.notify(event, resource);
      return;
    }
    if (!isCurrent()) return;

    entry.timer = setTimeout(() => {
      if (!isCurrent()) return;
      this.pending.delete(key);
      void this.notifyIfStillUnhealthy(event).catch((error) => this.logFailure(event.resourceId, error));
    }, graceSeconds * 1000);
    entry.timer.unref();
  }

  private async notifyIfStillUnhealthy(event: ResourceHealthChangedEvent): Promise<void> {
    const entries = await this.healthStore.listForResource(event.resourceId);
    const current = entries.find((candidate) => candidate.identifier === event.identifier);
    const resource = await this.recipientStore.findResource(event.resourceId);
    if (!resource || current?.status !== ResourceHealthStatus.UNHEALTHY) {
      this.logger.debug(
        `Resource ${event.resourceId} "${event.identifier}" is gone or healthy again; skipping notifications`,
      );
      return;
    }

    await this.notify(
      new ResourceHealthChangedEvent(
        event.resourceId,
        event.identifier,
        current.status,
        current.reason,
        event.previousStatus,
      ),
      resource,
    );
  }

  private async notify(event: ResourceHealthChangedEvent, known?: NotifiedResource | null): Promise<void> {
    const resource = known === undefined ? await this.recipientStore.findResource(event.resourceId) : known;
    if (!resource) {
      this.logger.warn(`Health event for missing resource ${event.resourceId}; skipping notifications`);
      return;
    }

    const recipients = await this.collectRecipients(resource);
    if (recipients.length === 0) {
      return;
    }

    const becameUnhealthy = event.status === ResourceHealthStatus.UNHEALTHY;
    await this.notifications.dispatch({
      category: NotificationCategory.RESOURCE_HEALTH,
      recipients,
      title: (recipient) =>
        t(recipient.locale, becameUnhealthy ? 'titleDegraded' : 'titleRecovered', { resourceName: resource.name }),
      body: (recipient) =>
        event.reason ??
        t(recipient.locale, 'bodyStatusChanged', {
          resourceName: resource.name,
          previousStatus: event.previousStatus ?? t(recipient.locale, 'statusUnknown'),
          status: event.status,
        }),
      url: `/resources/${resource.id}`,
      severity: becameUnhealthy ? 'warning' : 'info',
      sendEmail: (recipient) =>
        this.notifications.sendEmailTemplate(recipient, NotificationCategory.RESOURCE_HEALTH, {
          resource: { id: resource.id, name: resource.name },
          health: {
            status: event.status,
            previousStatus: event.previousStatus,
            reason: event.reason,
            identifier: event.identifier,
          },
        }),
    });
  }

  private logFailure(resourceId: number, error: Error): void {
    this.logger.error(
      `Failed to process health-change notification for resource ${resourceId}: ${error.message}`,
      error.stack,
    );
  }

  private async collectRecipients(resource: { id: number; groupIds: number[] }): Promise<NotificationRecipient[]> {
    const adminIds = await this.rbacService.getUserIdsWithPermission('resources.maintenance.manage');
    const admins = adminIds.length > 0 ? await this.recipientStore.findUsersByIds(adminIds) : [];
    const introducerUsers = await this.recipientStore.findIntroducerUsers(resource.id, resource.groupIds);

    const byId = new Map<number, NotificationRecipient>();
    for (const admin of admins) {
      if (admin.email) {
        byId.set(admin.id, admin);
      }
    }
    for (const user of introducerUsers) {
      if (user.email && !byId.has(user.id)) {
        byId.set(user.id, user);
      }
    }

    return Array.from(byId.values());
  }
}

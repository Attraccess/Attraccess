import { Injectable, Logger, OnApplicationBootstrap, Inject } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CronTimer } from '../../../metrics/instrumentation/cron/cron.helper';
import { NotificationDispatchService } from '../../../notifications/notification-dispatch.service';
import { NotificationCategory } from '../../../notifications/notification-types';
import { createTranslator } from '../../../i18n/translate';
import { ResourceUsageService } from '../sessions/resource-usage.service';
import * as en from './session-duration.en.json';
import * as de from './session-duration.de.json';
import { SESSION_DEADLINE_STORE, SessionDeadlineStore } from './session-deadline-store.port';
import { ENDING_SOON_OFFSETS_MINUTES, MINUTE_MS } from './session-duration.rules';

const t = createTranslator({ en, de });
const BATCH = 100;

/**
 * Ends sessions that reached their deadline and warns their owners shortly before. Every API instance runs it; the
 * store's conditional updates and the machine's session-change turns make each end and each warning happen once.
 * A session that became overdue while the API was down ends on the first run after start-up.
 */
@Injectable()
export class SessionAutoEndService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SessionAutoEndService.name);
  private readonly running = new Set<string>();
  /** Sessions whose last automatic end failed, as far as this instance knows. */
  private readonly failed = new Set<number>();

  constructor(
    private readonly usage: ResourceUsageService,
    private readonly notifications: NotificationDispatchService,
    @Inject(SESSION_DEADLINE_STORE) private readonly deadlines: SessionDeadlineStore,
    private readonly cronTimer: CronTimer,
  ) {}

  onApplicationBootstrap(): void {
    void this.run();
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async run(): Promise<void> {
    await Promise.all([
      this.unlessRunning('session_auto_end', async () => {
        await this.endOverdueSessions(new Date());
        // Ending sessions runs their stop flows and can take a while: the warnings use the time they start at.
        await this.sendEndingSoonWarnings(new Date());
      }),
      this.unlessRunning('session_auto_end_retry', () => this.retryFailedEnds(new Date())),
    ]);
  }

  private async unlessRunning(job: 'session_auto_end' | 'session_auto_end_retry', work: () => Promise<unknown>) {
    if (this.running.has(job)) return;
    this.running.add(job);
    try {
      await this.cronTimer.time(job, work);
    } catch (error) {
      this.logger.error(`Automatic session end run failed: ${(error as Error).message}`, (error as Error).stack);
    } finally {
      this.running.delete(job);
    }
  }

  /** Ends the sessions no run failed to end before. */
  async endOverdueSessions(now: Date): Promise<number> {
    let ended = 0;
    // Sessions this run tried but did not end stay overdue: one that failed, or one another stop is ending right now
    // (a manual stop, another instance). They wait for the next run, so the loop neither repeats nor starves on them.
    const skipped = new Set(this.failed);
    for (;;) {
      const overdue = (await this.deadlines.findOverdue(now, BATCH + skipped.size)).filter(
        (session) => !skipped.has(session.id),
      );
      if (overdue.length === 0) return ended;
      for (const session of overdue) {
        if (await this.end(session)) ended += 1;
        else skipped.add(session.id);
      }
    }
  }

  /**
   * Tries those again whose end failed before. They can fail for hours, as with an iPad nobody opens the app on, and each
   * try may wait for a device: so they run apart from the sessions that are due for the first time.
   */
  async retryFailedEnds(now: Date): Promise<void> {
    if (this.failed.size === 0) return;
    const before = new Set(this.failed);
    const limit = BATCH + before.size;
    const overdue = await this.deadlines.findOverdue(now, limit);
    if (overdue.length < limit) {
      const ids = new Set(overdue.map(({ id }) => id));
      for (const id of before) if (!ids.has(id)) this.failed.delete(id);
    }
    for (const session of overdue) if (before.has(session.id)) await this.end(session);
  }

  private async end({ id, resourceId }: { id: number; resourceId: number }): Promise<boolean> {
    try {
      const isEnded = Boolean(await this.usage.endSessionAutomatically(resourceId, id));
      this.failed.delete(id);
      return isEnded;
    } catch (error) {
      this.failed.add(id);
      this.logger.warn(
        `Ending session ${id} of resource ${resourceId} automatically failed: ${(error as Error).message}`,
      );
      return false;
    }
  }

  /** Sends the smallest due offset only: a run that was late for the 15 minute warning does not also send the 5. */
  async sendEndingSoonWarnings(now: Date): Promise<void> {
    const largest = Math.max(...ENDING_SOON_OFFSETS_MINUTES);
    const smallest = Math.min(...ENDING_SOON_OFFSETS_MINUTES);
    for (const session of await this.deadlines.findEndingWithin(now, largest, smallest)) {
      if (!session.autoEndAt || !session.user || !session.resource) continue;
      const remainingMinutes = (session.autoEndAt.getTime() - now.getTime()) / MINUTE_MS;
      const offset = Math.min(...ENDING_SOON_OFFSETS_MINUTES.filter((candidate) => remainingMinutes <= candidate));
      if (!Number.isFinite(offset)) continue;
      const sent = session.autoEndWarnedOffsetMinutes;
      if (sent !== null && sent <= offset) continue;
      if (!(await this.deadlines.claimWarning(session.id, session.autoEndAt, offset))) continue;

      const { user: recipient, resource } = session;
      const endsAt = session.autoEndAt;
      const minutes = Math.max(1, Math.ceil(remainingMinutes));
      await this.notifications
        .dispatch({
          category: NotificationCategory.RESOURCE_SESSION_ENDING_SOON,
          recipients: [recipient],
          title: (r) => t(r.locale, 'endingSoonTitle', { resourceName: resource.name }),
          body: (r) => t(r.locale, minutes === 1 ? 'endingSoonBodyOne' : 'endingSoonBody', { minutes }),
          url: `/resources/${resource.id}`,
          severity: 'warning',
          dedupeKey: `resource_session_ending_soon:${session.id}:${endsAt.getTime()}:${offset}`,
          sendEmail: (r) =>
            this.notifications.sendEmailTemplate(r, NotificationCategory.RESOURCE_SESSION_ENDING_SOON, {
              resource: { id: resource.id, name: resource.name },
              session: { id: session.id, endsAt, minutesLeft: minutes },
            }),
        })
        .catch((error: unknown) =>
          this.logger.warn(`Ending-soon notification for session ${session.id} failed: ${(error as Error).message}`),
        );
    }
  }
}

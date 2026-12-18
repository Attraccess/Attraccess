import { Injectable, Logger, OnModuleInit, Inject } from '@nestjs/common';
import type { ReaderUiAlertKind, ReaderUiAlertRecord } from '@attraccess/application-models';
import { READER_UI_ALERT_STORE, type ReaderUiAlertScope, type ReaderUiAlertStore } from './reader-ui-alerts.port';
import { AUDIT_RECORDER, AuditRecorder, SYSTEM_AUDIT_ACTOR } from '../../audit/recorder/audit-event';
import { auditActorFields, type AuditActor } from './audit-actor';
import { MetricsService } from '../../metrics/metrics.service';
import { READER_UI_TIMING } from '@attraccess/plugins-backend-sdk';

const KINDS: ReaderUiAlertKind[] = ['breaker-open', 'load-failure', 'crash-loop'];

/** Host-owned admin alerts for the reader UI (ATT-1187 D9). */
@Injectable()
export class ReaderUiAlertsService implements OnModuleInit {
  private readonly logger = new Logger(ReaderUiAlertsService.name);
  /** Hot-path lookup for crash-loop suspension; mirrors the open crash-loop rows. */
  private readonly suspendedReaders = new Map<number, number>();
  private readonly suspendTimers = new Map<number, NodeJS.Timeout>();
  private readonly listeners = new Set<(alert: ReaderUiAlertRecord) => void>();

  constructor(
    @Inject(READER_UI_ALERT_STORE) private readonly store: ReaderUiAlertStore,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly metrics: MetricsService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const open = await this.listOpen();
      for (const alert of open) {
        // The retired time-zone-conflict alert: nothing raises or shows it any more, so open ones are closed quietly
        // (no audit entry). A failure must not keep the crash-loop suspensions below from being restored.
        if ((alert.kind as string) === 'time-zone-conflict') {
          await this.store.clear(alert.id, null).catch((error: unknown) => {
            this.logger.warn(`Could not close retired reader UI alert ${alert.id}: ${(error as Error).message}`);
          });
          continue;
        }
        if (alert.kind !== 'crash-loop' || !alert.readerId) continue;
        // Keep the original deadline: a restart must not extend the suspension.
        if (Date.now() - alert.createdAt.getTime() >= READER_UI_TIMING.crashLoopSuspendMs) {
          await this.clear(alert.id, undefined);
        } else {
          this.suspend(alert.readerId, alert.createdAt.getTime());
        }
      }
      await this.refreshGauge();
    } catch (error) {
      this.logger.warn(`Could not load reader UI alerts: ${(error as Error).message}`);
    }
  }

  onCleared(listener: (alert: ReaderUiAlertRecord) => void): void {
    this.listeners.add(listener);
  }

  listOpen(): Promise<ReaderUiAlertRecord[]> {
    return this.store.listOpen();
  }

  async raise(kind: ReaderUiAlertKind, message: string, scope: ReaderUiAlertScope): Promise<ReaderUiAlertRecord> {
    const [existing] = await this.store.listOpenInScope(kind, scope);
    if (existing) return existing;
    const alert = await this.store.open({
      kind,
      message: message.slice(0, 300),
      plugin: scope.plugin ?? null,
      readerId: scope.readerId ?? null,
    });
    if (kind === 'crash-loop' && scope.readerId) this.suspend(scope.readerId);
    await this.record(alert, 'created', undefined);
    await this.refreshGauge();
    return alert;
  }

  findOpen(id: number): Promise<ReaderUiAlertRecord | null> {
    return this.store.findOpen(id);
  }

  /** `actor` is the admin who cleared it; none when the host clears it itself (e.g. a breaker closed). */
  async clear(id: number, actor: AuditActor | undefined): Promise<ReaderUiAlertRecord | null> {
    const open = await this.findOpen(id);
    if (!open) return null;
    const alert = await this.store.clear(id, actor?.id ?? null);
    if (alert.kind === 'crash-loop' && alert.readerId) this.unsuspend(alert.readerId);
    await this.record(alert, 'cleared', actor);
    await this.refreshGauge();
    this.listeners.forEach((listener) => listener(alert));
    return alert;
  }

  /** Clears every open alert matching a scope, e.g. when a breaker closes by itself. */
  async clearWhere(kind: ReaderUiAlertKind, scope: ReaderUiAlertScope): Promise<void> {
    const open = await this.store.listOpenInScope(kind, scope);
    for (const alert of open) await this.clear(alert.id, undefined);
  }

  /** Crash-loop suspension lapses after 30 minutes without another panic, or when an admin clears the alert. */
  isReaderSuspended(readerId: number): boolean {
    const at = this.suspendedReaders.get(readerId);
    if (at === undefined) return false;
    if (Date.now() - at < READER_UI_TIMING.crashLoopSuspendMs) return true;
    void this.clearWhere('crash-loop', { readerId }).catch(() => undefined);
    this.unsuspend(readerId);
    return false;
  }

  /** Another panic-class reset while suspended restarts the 30 minute window. */
  touchCrash(readerId: number): void {
    if (this.suspendedReaders.has(readerId)) this.suspend(readerId);
  }

  private suspend(readerId: number, since = Date.now()): void {
    this.suspendedReaders.set(readerId, since);
    const previous = this.suspendTimers.get(readerId);
    if (previous) clearTimeout(previous);
    const timer = setTimeout(
      () => this.isReaderSuspended(readerId),
      READER_UI_TIMING.crashLoopSuspendMs - (Date.now() - since) + 1000,
    );
    timer.unref?.();
    this.suspendTimers.set(readerId, timer);
  }

  private unsuspend(readerId: number): void {
    this.suspendedReaders.delete(readerId);
    const timer = this.suspendTimers.get(readerId);
    if (timer) clearTimeout(timer);
    this.suspendTimers.delete(readerId);
  }

  private async refreshGauge(): Promise<void> {
    const open = await this.listOpen();
    for (const kind of KINDS) {
      this.metrics.readerUiOpenAlerts.set({ kind }, open.filter((alert) => alert.kind === kind).length);
    }
  }

  private async record(alert: ReaderUiAlertRecord, state: 'created' | 'cleared', actor: AuditActor | undefined) {
    await this.audit.record({
      domain: 'attractap',
      action: 'attractap.ui.alert_changed',
      actor: actor ? auditActorFields(actor) : SYSTEM_AUDIT_ACTOR,
      subject: { type: 'attractap.ui-alert', id: alert.id },
      details: {
        kind: alert.kind,
        state,
        ...(alert.plugin ? { plugin: alert.plugin } : {}),
        ...(alert.readerId ? { readerId: alert.readerId } : {}),
      },
    });
  }
}

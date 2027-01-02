/** Publishing a configuration version to its controller, and what the controller answers. */
import type { WagoConfigurationRevision } from './revision.entity';

import { type WagoAuditLifecycle, WagoAudit } from '../audit/index';

import { NotFoundException, ConflictException } from '@nestjs/common';

import { configurationFlowImpacts, type ConfigurationImpact } from './flow-references';

import { PluginStorageUniqueViolation, type PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';

import { configurationHash, type ConfigurationValidationError } from './model';
import { compatibilityError } from '../protocol/index';

import { validateEditorSnapshot } from './editor';

import type { WagoConfigurationDraft } from './draft.entity';

import type { WagoControllerRow } from '../storage';

import { assertExpectedDraft, type WagoExpectedDraft } from './drafts';
import { configurationDesiredTopic, parseControllerJson, CONFIGURATION_PROTOCOL_VERSION } from '../protocol/index';
import { parseConfigurationReport } from './model';
import type { WagoController } from '../controllers/entity';
import type { WagoCore } from '../controllers/core';
import type { WagoSettingsStore } from '../controllers/settings';
import { MAX_PENDING_CONFIGURATION_REPORTS } from '../controllers/model';

import { requireRuntimeSupport } from './channel-enabled';

export interface WagoApplyOptions {
  /** Apply although flows would break. */
  force?: boolean;
  /** The saved draft the caller means; refused when somebody else saved another one since. */
  expectedDraft?: WagoExpectedDraft;
}

export type WagoApplyResult =
  | { status: 'applied'; revision: Omit<WagoConfigurationRevision, 'snapshot'> }
  | { status: 'invalid'; errors: ConfigurationValidationError[] }
  | { status: 'confirm'; impacts: ConfigurationImpact[] };

const desiredMessage = ({ revision, contentHash, snapshot }: WagoConfigurationRevision): string =>
  JSON.stringify({
    protocolVersion: CONFIGURATION_PROTOCOL_VERSION,
    revision,
    contentHash,
    snapshot: JSON.parse(snapshot),
  });

export class WagoPublications {
  private readonly reports = new Map<number, { pending: Map<number, Buffer>; processing: boolean }>();

  constructor(
    private readonly core: WagoCore,
    private readonly settings: WagoSettingsStore,
  ) {}

  /** Forgets what is still queued for a removed controller. */
  forget(controllerId: number): void {
    this.reports.delete(controllerId);
  }

  /** Publishes the saved draft as a new version, unless it is invalid or would break flows. */
  async applyDraft(
    controllerId: number,
    { force = false, expectedDraft }: WagoApplyOptions = {},
    principal?: PluginAuditPrincipal,
  ): Promise<WagoApplyResult> {
    return this.core.configurationLocks.run(controllerId, async () => {
      const controller = await this.core.claimedController(controllerId);
      this.requireConfigurationCompatibility(controller);
      const draft = await this.core.tables.configurationDrafts.findOne({ where: { controllerId } });
      if (expectedDraft !== undefined) assertExpectedDraft(expectedDraft, draft);
      if (!draft) throw new NotFoundException(`WAGO controller ${controllerId} has no configuration draft`);
      const snapshot = JSON.parse(draft.snapshot);
      const errors = validateEditorSnapshot(snapshot, controller.controllerModel);
      if (errors.length) return { status: 'invalid', errors };
      requireRuntimeSupport(snapshot, controller.capabilities);
      // Flows run against what the controller accepted; a rejected version never reached them.
      const [current] = await this.core.tables.configurationRevisions.find({
        where: { controllerId, state: { in: ['pending', 'published', 'applied'] } },
        orderBy: [{ field: 'revision', direction: 'desc' }],
        limit: 1,
      });
      const impacts = await configurationFlowImpacts(
        this.core.context,
        controllerId,
        current ? JSON.parse(current.snapshot) : null,
        snapshot,
      );
      if (impacts.length && !force) return { status: 'confirm', impacts };
      // Forced only when there were impacts to override; `force` without any changed nothing.
      const lifecycle = principal
        ? new WagoAudit(this.core.context).begin(
            principal,
            controllerId,
            impacts.length ? 'forced_publication' : 'publication',
          )
        : undefined;
      const { snapshot: _snapshot, ...revision } = await this.publishAudited(controller, draft, lifecycle);
      void _snapshot;
      return { status: 'applied', revision };
    });
  }

  private requireConfigurationCompatibility(controller: WagoControllerRow): void {
    const incompatibility = compatibilityError({
      protocolVersion: controller.protocolVersion,
      capabilities: JSON.parse(controller.capabilities) as string[],
    });
    if (incompatibility) throw new ConflictException(`Cannot publish configuration: ${incompatibility}`);
  }

  private async publishAudited(
    controller: WagoControllerRow,
    draft: WagoConfigurationDraft,
    lifecycle: WagoAuditLifecycle | undefined,
  ): Promise<WagoConfigurationRevision> {
    await lifecycle?.attempt();
    let allocated: number | undefined;
    try {
      const stored = await this.storeRevision(draft);
      allocated = stored.revision;
      const result = await this.publishRevision(controller, stored);
      await lifecycle?.finish('succeeded', { revision: result.revision });
      return result;
    } catch (error) {
      await lifecycle?.finish('failed', { revision: allocated });
      throw error;
    }
  }

  /** The version to dispatch: the next number, or the one that is still waiting to be delivered. */
  private async storeRevision(draft: WagoConfigurationDraft): Promise<WagoConfigurationRevision> {
    const { controllerId } = draft;
    const contentHash = configurationHash(JSON.parse(draft.snapshot));
    const previous = await this.latestRevision(controllerId);
    if (
      previous?.state === 'pending' &&
      previous.contentHash === contentHash &&
      (previous.presetProvenance ?? null) === (draft.presetProvenance ?? null)
    )
      return previous;
    try {
      return await this.core.tables.configurationRevisions.insert({
        controllerId,
        revision: (previous?.revision ?? 0) + 1,
        snapshot: draft.snapshot,
        presetProvenance: draft.presetProvenance ?? null,
        contentHash,
        state: 'pending',
        rejectionErrors: null,
        publishedAt: new Date().toISOString(),
        reportedAt: null,
      });
    } catch (error) {
      // Another writer allocated this revision number first.
      if (error instanceof PluginStorageUniqueViolation)
        throw new ConflictException('configuration changed while publishing; apply it again');
      throw error;
    }
  }

  private async latestRevision(controllerId: number): Promise<WagoConfigurationRevision | null> {
    const [revision] = await this.core.tables.configurationRevisions.find({
      where: { controllerId },
      orderBy: [{ field: 'revision', direction: 'desc' }],
      limit: 1,
    });
    return revision ?? null;
  }

  /**
   * An MQTT server keeps what was last published to a controller, also from a removed registration or an earlier stay
   * of the controller there, and the controller would run that. Replaces it with the latest version the controller
   * accepted or has not answered yet, or clears it. A rejected version is not sent again: after a setup the controller
   * would be left without any configuration. Call this before the controller subscribes on the server.
   */
  async retainLatest(controller: Pick<WagoController, 'id' | 'hardwareId'>, mqttServerId: number): Promise<void> {
    const [latest] = await this.core.tables.configurationRevisions.find({
      where: { controllerId: controller.id, state: { in: ['published', 'applied'] } },
      orderBy: [{ field: 'revision', direction: 'desc' }],
      limit: 1,
    });
    await this.retain(controller.hardwareId, mqttServerId, latest ? desiredMessage(latest) : '');
  }

  private async retain(hardwareId: string, mqttServerId: number, message: string): Promise<void> {
    const { operationalPrefix } = await this.settings.get();
    await this.core.context.mqtt.publish(
      mqttServerId,
      configurationDesiredTopic(operationalPrefix ?? 'attraccess/wago', hardwareId),
      message,
      { qos: 1, retain: true },
    );
  }

  private async publishRevision(
    controller: WagoController,
    revision: WagoConfigurationRevision,
  ): Promise<WagoConfigurationRevision> {
    if (!controller.mqttServerId) throw new ConflictException(`WAGO controller ${controller.id} has no MQTT server`);
    const incompatibility = compatibilityError({
      protocolVersion: controller.protocolVersion,
      capabilities: JSON.parse(controller.capabilities) as string[],
    });
    if (incompatibility) throw new ConflictException(`Cannot publish configuration: ${incompatibility}`);
    // Rechecks publications at dispatch; the snapshot is never altered.
    requireRuntimeSupport(JSON.parse(revision.snapshot), controller.capabilities);
    await this.retain(controller.hardwareId, controller.mqttServerId, desiredMessage(revision));
    // A report that already settled the revision (applied or rejected) is never moved back to published.
    const published = await this.core.tables.configurationRevisions.update(
      { id: revision.id, state: { in: ['pending', 'published'] } },
      { state: 'published' },
    );
    if (published) return { ...revision, state: 'published' };
    return (await this.core.tables.configurationRevisions.get(revision.id)) ?? revision;
  }

  enqueueConfigurationReport(controllerId: number, payload: Buffer): void {
    const queue = this.reports.get(controllerId) ?? { pending: new Map(), processing: false };
    this.reports.set(controllerId, queue);
    if (queue.processing) {
      // Preserve acknowledgements for distinct immutable revisions in arrival order. A report that is
      // too large, too deep or not JSON is dropped here, so the pending queue only holds bounded payloads.
      let revision: number | null;
      try {
        revision = this.configurationReportRevision(payload);
      } catch (error) {
        this.core.context.logger.warn(
          `Dropping invalid WAGO configuration report for controller ${controllerId}: ${(error as Error).message}`,
        );
        return;
      }
      const key = revision ?? Number.NaN;
      if (queue.pending.has(key) || queue.pending.size < MAX_PENDING_CONFIGURATION_REPORTS)
        queue.pending.set(key, payload);
      else this.core.context.logger.warn(`Dropping excess WAGO configuration report for controller ${controllerId}`);
      return;
    }
    queue.processing = true;
    void this.processConfigurationReports(controllerId, payload, queue);
  }

  private async processConfigurationReports(
    controllerId: number,
    payload: Buffer,
    queue: { pending: Map<number, Buffer>; processing: boolean },
  ): Promise<void> {
    let next: Buffer | null = payload;
    while (next) {
      try {
        await this.onConfigurationReported(controllerId, next);
      } catch (error) {
        this.core.context.logger.warn(`Could not process WAGO configuration report: ${String(error)}`);
      }
      const pending = queue.pending.entries().next();
      if (pending.done) next = null;
      else {
        const [revision, report] = pending.value;
        queue.pending.delete(revision);
        next = report;
      }
    }
    queue.processing = false;
    if (this.reports.get(controllerId) === queue) this.reports.delete(controllerId);
  }

  /** Revision a queued report acknowledges; throws for a report outside the controller payload limits. */
  private configurationReportRevision(payload: Buffer): number | null {
    const report = parseControllerJson(payload, 'configuration report');
    const revision = report && typeof report === 'object' ? (report as { revision?: unknown }).revision : undefined;
    return Number.isSafeInteger(revision) && (revision as number) >= 1 ? (revision as number) : null;
  }

  async onConfigurationReported(controllerId: number, payload: Buffer): Promise<void> {
    let report: ReturnType<typeof parseConfigurationReport>;
    try {
      report = parseConfigurationReport(parseControllerJson(payload, 'configuration report'));
    } catch {
      this.core.context.logger.warn(`Ignoring invalid WAGO configuration report for controller ${controllerId}`);
      return;
    }
    if (!report) {
      this.core.context.logger.warn(`Ignoring malformed WAGO configuration report for controller ${controllerId}`);
      return;
    }
    await this.core.configurationLocks.run(controllerId, async () => {
      const revision = await this.core.tables.configurationRevisions.findOne({
        where: { controllerId, revision: report.revision },
      });
      if (!revision || revision.contentHash !== report.contentHash) return;
      // Still pending when the broker did not answer the publish in time, though the controller got it.
      if (revision.state !== 'published' && revision.state !== 'pending') return;
      await this.core.tables.configurationRevisions.update(
        { id: revision.id, state: revision.state },
        {
          state: report.errors.length ? 'rejected' : 'applied',
          rejectionErrors: report.errors.length ? JSON.stringify(report.errors) : null,
          reportedAt: new Date().toISOString(),
        },
      );
      this.core.controllersChanged();
    });
  }
}

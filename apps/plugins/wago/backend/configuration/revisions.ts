import type { WagoConfigurationRevision } from './revision.entity';

import { type WagoAuditLifecycle, WagoAudit } from '../audit/index';

import { NotFoundException, ConflictException } from '@nestjs/common';

import { configurationFlowImpacts, type ConfigurationImpact } from './flow-references';

import { PluginStorageUniqueViolation, type PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';

import { configurationHash, type ConfigurationValidationError } from './model';

import { validateEditorSnapshot } from './editor';

import type { WagoConfigurationDraft } from './draft.entity';

import { compatibilityError } from '../protocol/index';

import type { WagoControllerRow } from '../storage';

import { WagoDrafts, assertExpectedDraft, type WagoExpectedDraft } from './drafts';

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

export abstract class WagoRevisions extends WagoDrafts {
  protected async latestRevision(controllerId: number): Promise<WagoConfigurationRevision | null> {
    const [revision] = await this.revisions.find({
      where: { controllerId },
      orderBy: [{ field: 'revision', direction: 'desc' }],
      limit: 1,
    });
    return revision ?? null;
  }

  protected async auditRevision(
    lifecycle: WagoAuditLifecycle | undefined,
    operation: () => Promise<WagoConfigurationRevision>,
    allocated: () => number | undefined,
  ): Promise<WagoConfigurationRevision> {
    await lifecycle?.attempt();
    try {
      const result = await operation();
      await lifecycle?.finish('succeeded', { revision: result.revision });
      return result;
    } catch (error) {
      await lifecycle?.finish('failed', { revision: allocated() });
      throw error;
    }
  }

  protected requireConfigurationCompatibility(controller: WagoControllerRow): void {
    const incompatibility = compatibilityError({
      protocolVersion: controller.protocolVersion,
      capabilities: JSON.parse(controller.capabilities) as string[],
    });
    if (incompatibility) throw new ConflictException(`Cannot publish configuration: ${incompatibility}`);
  }

  /** Publishes the saved draft as a new version, unless it is invalid or would break flows. */
  async applyDraft(
    controllerId: number,
    { force = false, expectedDraft }: WagoApplyOptions = {},
    principal?: PluginAuditPrincipal,
  ): Promise<WagoApplyResult> {
    return this.withConfigurationLock(controllerId, async () => {
      const controller = await this.claimedController(controllerId);
      this.requireConfigurationCompatibility(controller);
      const draft = await this.drafts.findOne({ where: { controllerId } });
      if (expectedDraft !== undefined) assertExpectedDraft(expectedDraft, draft);
      if (!draft) throw new NotFoundException(`WAGO controller ${controllerId} has no configuration draft`);
      const snapshot = JSON.parse(draft.snapshot);
      const errors = validateEditorSnapshot(snapshot, controller.controllerModel);
      if (errors.length) return { status: 'invalid', errors };
      requireRuntimeSupport(snapshot, controller.capabilities);
      // Flows run against what the controller accepted; a rejected version never reached them.
      const [current] = await this.revisions.find({
        where: { controllerId, state: { in: ['pending', 'published', 'applied'] } },
        orderBy: [{ field: 'revision', direction: 'desc' }],
        limit: 1,
      });
      const impacts = await configurationFlowImpacts(
        this.context,
        controllerId,
        current ? JSON.parse(current.snapshot) : null,
        snapshot,
      );
      if (impacts.length && !force) return { status: 'confirm', impacts };
      // Forced only when there were impacts to override; `force` without any changed nothing.
      const lifecycle = principal
        ? new WagoAudit(this.context).begin(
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
      return await this.revisions.insert({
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

  /** Loads an earlier version into the draft. Nothing reaches the controller until it is applied. */
  async restoreRevision(controllerId: number, revision: number): Promise<WagoConfigurationDraft> {
    return this.withConfigurationLock(controllerId, async () => {
      await this.claimedController(controllerId);
      const source = await this.revisions.findOne({ where: { controllerId, revision } });
      if (!source) throw new NotFoundException(`WAGO configuration revision ${revision} not found`);
      return this.storeDraft({
        ...(await this.drafts.findOne({ where: { controllerId } })),
        controllerId,
        snapshot: source.snapshot,
        presetProvenance: source.presetProvenance ?? null,
        updatedAt: new Date().toISOString(),
      });
    });
  }
}

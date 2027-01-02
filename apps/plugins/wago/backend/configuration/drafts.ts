import { WagoConfigurationRevision } from './revision.entity';

import { WagoAudit, wagoAuditSummary } from '../audit/index';

import { ConflictException, HttpException, NotFoundException, BadRequestException } from '@nestjs/common';

import { type PluginAuditPrincipal, type PluginTransactionScope } from '@attraccess/plugins-backend-sdk';

import {
  applyPreset,
  type WagoPresetApplication,
  type WagoConfigurationSnapshot,
  canonicalSnapshot,
  configurationDiff,
  configurationHash,
  type ConfigurationValidationError,
  WAGO_PRESETS,
} from './model';

import {
  selectPresetChanges,
  validateEditorSnapshot,
  previewConfigurationPreset,
  editorMetadata,
  type ConfigurationEditorMetadata,
} from './editor';

import type { WagoConfigurationDraft, WagoConfigurationDraftInput } from './draft.entity';

import { applySelectedChanges, parsePresetProvenance } from '../controllers/model';

import { WagoRegistry } from '../controllers/registry';

/** Runs a parser of client content; what it refuses is the client's error, not the server's. */
function parseContent<T>(parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    throw new BadRequestException(error instanceof Error ? error.message : 'invalid configuration');
  }
}

export abstract class WagoDrafts extends WagoRegistry {
  async revisionsFor(
    controllerId: number,
    offset = 0,
    limit = 20,
  ): Promise<{ revisions: Array<Omit<WagoConfigurationRevision, 'snapshot'>>; offset: number; limit: number }> {
    await this.claimedController(controllerId);
    const pageOffset = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
    const pageLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20;
    const rows = await this.revisions.find({
      where: { controllerId },
      orderBy: [{ field: 'revision', direction: 'desc' }],
      offset: pageOffset,
      limit: pageLimit,
    });
    // The record port returns whole rows; the editor's history list never carries the snapshots.
    const revisions = rows.map(({ snapshot: _snapshot, ...summary }) => {
      void _snapshot;
      return summary;
    });
    return { revisions, offset: pageOffset, limit: pageLimit };
  }

  async applyPreset(
    controllerId: number,
    application: WagoPresetApplication,
    selectedPaths: string[],
    previewedDraftHash: string,
    submitted?: WagoConfigurationSnapshot,
    principal?: PluginAuditPrincipal,
  ): Promise<Pick<WagoConfigurationDraft, 'snapshot'>> {
    if (submitted) {
      const { controllerModel } = await this.claimedController(controllerId);
      return parseContent(() => ({
        snapshot: canonicalSnapshot(
          selectPresetChanges(submitted, application, selectedPaths, previewedDraftHash, controllerModel),
        ),
      }));
    }
    return this.withConfigurationLock(controllerId, async () => {
      const draft = await this.draftForPreset(controllerId);
      const snapshot = JSON.parse(draft.snapshot) as WagoConfigurationSnapshot;
      if (previewedDraftHash !== configurationHash(snapshot))
        throw new ConflictException('selected preset changes no longer match the configuration draft');
      const candidate = parseContent(() => applyPreset(snapshot, application));
      const diff = configurationDiff(snapshot, candidate);
      const validPaths = new Set(diff.map((change) => change.path));
      if (!Array.isArray(selectedPaths) || selectedPaths.some((path) => !validPaths.has(path)))
        throw new ConflictException('selected preset changes no longer match the configuration draft');
      const updatedSnapshot = applySelectedChanges(snapshot, diff, selectedPaths);
      if (configurationHash(updatedSnapshot) === configurationHash(snapshot)) return draft;
      const provenance = parsePresetProvenance(draft.presetProvenance);
      const metadata = this.metadataFromProvenance(draft.presetProvenance);
      const reapplied = [...provenance, ...metadata.presets].some((entry) => {
        if (!entry || typeof entry !== 'object') return false;
        const previous = entry as { presetId?: string; channelId?: string };
        return (
          previous.presetId === application.presetId &&
          (previous.channelId === application.channelId ||
            (!previous.channelId &&
              snapshot.logicalChannels.some(
                (channel) => channel.id === application.channelId && channel.profile === application.presetId,
              )))
        );
      });
      const details = {
        presetId: application.presetId,
        channelId: application.channelId,
        before: wagoAuditSummary(snapshot),
      };
      const persist = async () => {
        draft.snapshot = canonicalSnapshot(updatedSnapshot);
        draft.reviewedHash = null;
        const storedProvenance = draft.presetProvenance ? JSON.parse(draft.presetProvenance) : null;
        draft.presetProvenance = storedProvenance?.editor
          ? JSON.stringify({
              ...storedProvenance,
              editor: {
                ...metadata,
                presets: [
                  ...metadata.presets.filter((entry) => entry.channelId !== application.channelId),
                  application,
                ],
              },
            })
          : JSON.stringify([
              ...provenance.slice(-99),
              {
                presetId: application.presetId,
                channelId: application.channelId,
                appliedAt: new Date().toISOString(),
                selectedPaths,
              },
            ]);
        draft.updatedAt = new Date().toISOString();
        return this.storeDraft(draft);
      };
      // Classification and before/after evidence belong to this same configuration lock.
      return principal
        ? new WagoAudit(this.context).run(
            principal,
            controllerId,
            reapplied ? 'preset_reapplication' : 'preset_application',
            details,
            persist,
            (saved) => ({ ...details, after: wagoAuditSummary(JSON.parse(saved.snapshot)) }),
          )
        : persist();
    });
  }

  protected async draftForPreset(controllerId: number): Promise<WagoConfigurationDraft> {
    await this.claimedController(controllerId);
    const draft = await this.drafts.findOne({ where: { controllerId } });
    if (!draft) throw new NotFoundException(`WAGO controller ${controllerId} has no configuration draft`);
    return draft;
  }

  async validateDraft(
    controllerId: number,
    snapshot?: unknown,
  ): Promise<{ valid: boolean; errors: ConfigurationValidationError[] }> {
    const { controllerModel } = await this.claimedController(controllerId);
    const draft = await this.drafts.findOne({ where: { controllerId } });
    if (!draft && snapshot === undefined)
      throw new NotFoundException(`WAGO controller ${controllerId} has no configuration draft`);
    const errors = validateEditorSnapshot(
      snapshot === undefined && draft ? JSON.parse(draft.snapshot) : snapshot,
      controllerModel,
    );
    return { valid: errors.length === 0, errors };
  }

  async previewPreset(controllerId: number, application: WagoPresetApplication, snapshot?: WagoConfigurationSnapshot) {
    const { controllerModel } = await this.claimedController(controllerId);
    const draft = await this.drafts.findOne({ where: { controllerId } });
    const source =
      snapshot ?? (draft ? JSON.parse(draft.snapshot) : { version: 1, physicalPoints: [], logicalChannels: [] });
    return parseContent(() => previewConfigurationPreset(source, application, controllerModel));
  }

  presets() {
    return WAGO_PRESETS;
  }

  async saveDraft(
    controllerId: number,
    snapshot: unknown,
    metadata?: ConfigurationEditorMetadata,
    principal?: PluginAuditPrincipal,
    expectedDraft?: Pick<WagoConfigurationDraft, 'snapshot' | 'presetProvenance' | 'updatedAt'> | null,
  ): Promise<WagoConfigurationDraft> {
    return this.withConfigurationLock(controllerId, async () => {
      const previous = await this.getDraft(controllerId);
      if (
        expectedDraft !== undefined &&
        (expectedDraft === null
          ? previous !== null
          : !previous ||
            expectedDraft.snapshot !== previous.snapshot ||
            expectedDraft.updatedAt !== previous.updatedAt ||
            expectedDraft.presetProvenance !== previous.presetProvenance)
      ) {
        throw new ConflictException('Saved draft changed. Reload it before saving your edits.');
      }
      const validatedMetadata = metadata === undefined ? undefined : parseContent(() => editorMetadata(metadata));
      const previousMetadata = this.metadataFromProvenance(previous?.presetProvenance);
      const before = previous ? JSON.parse(previous.snapshot) : null;
      const candidate = snapshot as WagoConfigurationSnapshot;
      let persist = () => this.saveDraftWhileLocked(controllerId, snapshot, validatedMetadata);
      if (principal && validateEditorSnapshot(snapshot).length === 0) {
        // The editor appends provenance only for an explicit Apply action. Consume
        // persisted occurrences so ordinary edits and retried saves are not reapplications.
        const persistedApplications = previousMetadata.presets.map((entry) => configurationHash(entry));
        const appliedPresets = new Set(previousMetadata.presets.map((entry) => `${entry.presetId}:${entry.channelId}`));
        for (const application of validatedMetadata?.presets ?? []) {
          if (
            !candidate.logicalChannels.some(
              (channel) =>
                channel.id === application.channelId && channel.physicalPointId === application.physicalPointId,
            )
          )
            continue;
          const persistedIndex = persistedApplications.indexOf(configurationHash(application));
          if (persistedIndex !== -1) {
            persistedApplications.splice(persistedIndex, 1);
            continue;
          }
          const presetChannel = `${application.presetId}:${application.channelId}`;
          const reapplied = appliedPresets.has(presetChannel);
          appliedPresets.add(presetChannel);
          const operation = persist;
          const details = {
            presetId: application.presetId,
            channelId: application.channelId,
            before: wagoAuditSummary(before),
          };
          persist = () =>
            new WagoAudit(this.context).run(
              principal,
              controllerId,
              reapplied ? 'preset_reapplication' : 'preset_application',
              details,
              operation,
              (saved) => ({ ...details, after: wagoAuditSummary(JSON.parse(saved.snapshot)) }),
            );
        }
        for (const profile of candidate.modbus?.profiles ?? []) {
          const old = (before as WagoConfigurationSnapshot | null)?.modbus?.profiles.find(
            (entry) => entry.id === profile.id,
          );
          if (old && configurationHash(old) === configurationHash(profile)) continue;
          const operation = persist;
          const details = { profileId: profile.id, profileVersion: profile.version, before: wagoAuditSummary(before) };
          persist = () =>
            new WagoAudit(this.context).run(
              principal,
              controllerId,
              old ? 'profile_change' : 'profile_creation',
              details,
              operation,
              (saved) => ({ ...details, after: wagoAuditSummary(JSON.parse(saved.snapshot)) }),
            );
        }
      }
      return persist();
    });
  }

  async getConfigurationBaseline(controllerId: number): Promise<WagoConfigurationRevision | null> {
    await this.claimedController(controllerId);
    const [revision] = await this.revisions.find({
      where: { controllerId, state: 'applied' },
      orderBy: [{ field: 'revision', direction: 'desc' }],
      limit: 1,
    });
    return revision ?? null;
  }

  /** Stores the draft: one per controller, created on first save. */
  protected storeDraft(
    draft: WagoConfigurationDraftInput,
    scope?: PluginTransactionScope,
  ): Promise<WagoConfigurationDraft> {
    return this.drafts.upsert(draft, {
      conflictOn: ['controllerId'],
      update: ['snapshot', 'reviewedHash', 'presetProvenance', 'updatedAt'],
      scope,
    });
  }

  async getDraft(controllerId: number): Promise<WagoConfigurationDraft | null> {
    await this.claimedController(controllerId);
    return this.drafts.findOne({ where: { controllerId } });
  }
}

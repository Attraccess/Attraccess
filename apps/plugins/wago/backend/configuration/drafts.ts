/** The configuration draft of a controller and the history of its versions. */
import { ConflictException, HttpException, BadRequestException, NotFoundException } from '@nestjs/common';
import { type PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import { WagoAudit, wagoAuditSummary } from '../audit/index';
import type { WagoCore } from '../controllers/core';
import type { WagoConfigurationDraft, WagoConfigurationDraftInput } from './draft.entity';
import type { WagoConfigurationRevision } from './revision.entity';
import { canonicalSnapshot, configurationHash, type WagoConfigurationSnapshot } from './model';
import { validateEditorSnapshot, editorMetadata, type ConfigurationEditorMetadata } from './editor';

/** The draft a client last saw; `null`: there was none. */
export type WagoExpectedDraft = Pick<WagoConfigurationDraft, 'snapshot' | 'presetProvenance' | 'updatedAt'> | null;

/** One entry of the version history. */
export type WagoRevisionSummary = Omit<WagoConfigurationRevision, 'snapshot'> & {
  /** The configuration the controller runs: the newest version it confirmed. */
  active: boolean;
  /** Only for a rejected version, to name the parts its errors point at. */
  snapshot?: string;
};

/** Refuses to overwrite or apply a draft somebody else saved since the client read it. */
export function assertExpectedDraft(expected: WagoExpectedDraft, saved: WagoConfigurationDraft | null): void {
  if (
    expected === null
      ? saved !== null
      : !saved ||
        expected.snapshot !== saved.snapshot ||
        expected.updatedAt !== saved.updatedAt ||
        expected.presetProvenance !== saved.presetProvenance
  )
    throw new ConflictException('Saved draft changed. Reload it before saving your edits.');
}

/** Runs a parser of client content; what it refuses is the client's error, not the server's. */
function parseContent<T>(parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    throw new BadRequestException(error instanceof Error ? error.message : 'invalid configuration');
  }
}

export class WagoDraftStore {
  constructor(private readonly core: WagoCore) {}

  async revisionsFor(
    controllerId: number,
    offset = 0,
    limit = 20,
  ): Promise<{ revisions: WagoRevisionSummary[]; offset: number; limit: number }> {
    await this.core.claimedController(controllerId);
    const pageOffset = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
    const pageLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20;
    const rows = await this.core.tables.configurationRevisions.find({
      where: { controllerId },
      orderBy: [{ field: 'revision', direction: 'desc' }],
      offset: pageOffset,
      limit: pageLimit,
    });
    // Only its number: an open page reads this every few seconds, and a whole version can be large.
    const active = (
      await this.core.tables.configurationRevisions.aggregate('revision', { controllerId, state: 'applied' })
    ).max;
    // The record port returns whole rows; only a rejected version needs its snapshot in the list.
    const revisions = rows.map(({ snapshot, ...summary }) => ({
      ...summary,
      active: summary.revision === active,
      ...(summary.state === 'rejected' ? { snapshot } : {}),
    }));
    return { revisions, offset: pageOffset, limit: pageLimit };
  }

  async saveDraft(
    controllerId: number,
    snapshot: unknown,
    metadata?: ConfigurationEditorMetadata,
    principal?: PluginAuditPrincipal,
    expectedDraft?: WagoExpectedDraft,
  ): Promise<WagoConfigurationDraft> {
    return this.core.configurationLocks.run(controllerId, async () => {
      const previous = await this.getDraft(controllerId);
      if (expectedDraft !== undefined) assertExpectedDraft(expectedDraft, previous);
      const validatedMetadata = metadata === undefined ? undefined : parseContent(() => editorMetadata(metadata));
      const before = previous ? (JSON.parse(previous.snapshot) as WagoConfigurationSnapshot) : null;
      const candidate = snapshot as WagoConfigurationSnapshot;
      let persist = () => this.saveDraftWhileLocked(controllerId, snapshot, validatedMetadata);
      if (principal && validateEditorSnapshot(snapshot).length === 0) {
        for (const profile of candidate.modbus?.profiles ?? []) {
          const old = before?.modbus?.profiles.find((entry) => entry.id === profile.id);
          if (old && configurationHash(old) === configurationHash(profile)) continue;
          const operation = persist;
          const details = { profileId: profile.id, profileVersion: profile.version, before: wagoAuditSummary(before) };
          persist = () =>
            new WagoAudit(this.core.context).run(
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
    await this.core.claimedController(controllerId);
    const [revision] = await this.core.tables.configurationRevisions.find({
      where: { controllerId, state: 'applied' },
      orderBy: [{ field: 'revision', direction: 'desc' }],
      limit: 1,
    });
    return revision ?? null;
  }

  private async saveDraftWhileLocked(
    controllerId: number,
    snapshot: unknown,
    metadata?: ConfigurationEditorMetadata,
  ): Promise<WagoConfigurationDraft> {
    await this.core.claimedController(controllerId);
    const provenance = metadata && JSON.stringify({ editor: metadata });
    const existing = await this.core.tables.configurationDrafts.findOne({ where: { controllerId } });
    return this.storeDraft({
      ...existing,
      controllerId,
      snapshot: canonicalSnapshot(snapshot),
      presetProvenance: provenance ?? existing?.presetProvenance ?? null,
      updatedAt: new Date().toISOString(),
    });
  }

  /** Stores the draft: one per controller, created on first save. */
  storeDraft(draft: WagoConfigurationDraftInput): Promise<WagoConfigurationDraft> {
    return this.core.tables.configurationDrafts.upsert(draft, {
      conflictOn: ['controllerId'],
      update: ['snapshot', 'presetProvenance', 'updatedAt'],
    });
  }

  async getDraft(controllerId: number): Promise<WagoConfigurationDraft | null> {
    await this.core.claimedController(controllerId);
    return this.core.tables.configurationDrafts.findOne({ where: { controllerId } });
  }

  /** Loads an earlier version into the draft. Nothing reaches the controller until it is applied. */
  async restoreRevision(controllerId: number, revision: number): Promise<WagoConfigurationDraft> {
    return this.core.configurationLocks.run(controllerId, async () => {
      await this.core.claimedController(controllerId);
      const source = await this.core.tables.configurationRevisions.findOne({ where: { controllerId, revision } });
      if (!source) throw new NotFoundException(`WAGO configuration revision ${revision} not found`);
      return this.storeDraft({
        ...(await this.core.tables.configurationDrafts.findOne({ where: { controllerId } })),
        controllerId,
        snapshot: source.snapshot,
        presetProvenance: source.presetProvenance ?? null,
        updatedAt: new Date().toISOString(),
      });
    });
  }
}

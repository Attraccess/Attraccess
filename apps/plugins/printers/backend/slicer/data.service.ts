// Removing what slicing keeps: with a printer, with a deleted person, and files nobody used for too long.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { PluginContext, PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { rm } from 'node:fs/promises';
import type { MeshInfo } from '../../shared/slicer/types';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { deletedUsers, PrinterFiles } from '../files/file.service';
import type { SliceProjectRow } from '../storage';
import { atomically } from './atomically';
import { SliceProjects } from './projects.service';
import { SliceQueue } from './queue.service';
import { SlicerSettings } from './settings.service';

const SWEEP_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 100;
/** What a process that ended in the middle left behind is deleted after this time. */
const ORPHAN_AGE_MS = DAY_MS;

@Injectable()
export class SlicingData implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(SliceProjects) private readonly projects: SliceProjects,
    @Inject(SliceQueue) private readonly queue: SliceQueue,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(
      () => void this.sweep().catch((error) => this.context.logger.warn?.(`Removing old models failed: ${error}`)),
      SWEEP_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** A file with its plates, jobs, results and models; with `unusedSince` only when nobody used it since. */
  async remove({ id }: Pick<SliceProjectRow, 'id'>, unusedSince?: Date): Promise<void> {
    await atomically(this.context.persistence, async (scope) => {
      const project = await this.projects.stored(id, scope);
      if (!project) return;
      if (unusedSince) {
        const jobs = await this.queue.of([id], scope);
        const isQueued = jobs.some((job) => job.state === 'waiting' || job.state === 'running');
        if (isQueued || project.lastUsedAt >= unusedSince) return;
      }
      await this.queue.drop({ projectId: id }, scope);
      await this.files.removeResults(id, scope);
      await this.projects.remove(project, scope);
    });
  }

  /** Before the printer's rows go: its slices. Files and models stay; its plates go with its row. */
  async removePrinter(printerId: number, scope: PluginTransactionScope): Promise<void> {
    await this.queue.drop({ printerId }, scope);
  }

  private async *all(): AsyncGenerator<SliceProjectRow> {
    let batch: SliceProjectRow[] = [];
    do {
      batch = await this.projects.batch(batch.at(-1)?.id ?? 0, BATCH);
      yield* batch;
    } while (batch.length === BATCH);
  }

  private async removeOfDeletedUsers(): Promise<void> {
    const owned: SliceProjectRow[] = [];
    for await (const project of this.all()) owned.push(project);
    const gone = new Set(await deletedUsers(this.context, new Set(owned.map((project) => project.userId))));
    for (const project of owned) if (gone.has(project.userId)) await this.remove(project);
  }

  /** Deletes files that belong to no project and no job. */
  async removeStrayFiles(olderThanMs = ORPHAN_AGE_MS): Promise<void> {
    const old = await this.projects.oldFiles(Date.now() - olderThanMs);
    if (old.size === 0) return;
    const known = await this.queue.artifacts();
    for await (const project of this.all()) for (const mesh of project.meshes as MeshInfo[]) known.add(mesh.id);
    const stray = [...old].flatMap(([id, paths]) => (known.has(id) ? [] : paths));
    await Promise.all(stray.map((path) => rm(path, { force: true })));
  }

  async sweep(): Promise<void> {
    await this.removeOfDeletedUsers();
    await this.removeUnused();
    await this.removeStrayFiles();
  }

  private async removeUnused(): Promise<void> {
    const { retentionDays } = await this.settings.limits();
    if (retentionDays === null) return;
    const before = new Date(this.clock().getTime() - retentionDays * DAY_MS);
    for (const project of await this.projects.stale(before)) await this.remove(project, before);
  }
}

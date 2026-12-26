// The queue of slices, shared by all API instances: a job is claimed by a compare-and-set update into one of the
// unique slots, and its instance keeps it alive. A job that falls silent has lost its instance and fails. A finished
// slice is kept as the file's result for that printer.
import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  PluginStorageUniqueViolation,
  type PluginContext,
  type PluginStorageWhere,
  type PluginTransactionScope,
} from '@attraccess/plugins-backend-sdk';
import { readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { failureText, PrinterFailure } from '../control/failure';
import { PrinterFiles } from '../files/file.service';
import { PrinterStore } from '../printers/store';
import type { SliceJobRow } from '../storage';
import { atomically } from './atomically';
import { SlicerError } from './client';
import { MAX_QUEUED_JOBS_PER_USER } from './limits';
import { SliceProjects } from './projects.service';
import { SlicerSettings } from './settings.service';
import { failureOf, SLICING_ERROR, Slicing, type JobResult, type PreparedSlice } from './slice.service';

/** A new slice and a free place start the next one at once; this is for places another instance freed. */
const TICK_MS = 5000;
const HEARTBEAT_MS = 5000;
const SILENT_MS = 60_000;
const BATCH = 100;

/** For the log: people are told in words of their own. */
const reasonOf = (error: unknown): string => {
  if (error instanceof SlicerError) {
    // What OrcaSlicer says to this one names the objects of a model.
    const details = error.returnCode === SLICING_ERROR ? undefined : error.details;
    return [error.problem, error.returnCode, details].filter((part) => part !== undefined).join(' ');
  }
  return error instanceof Error ? error.message : String(error);
};

export interface SliceRequest {
  projectId: number;
  printerId: number;
  userId: number;
  input: string;
  setup: string;
  /** The person may use "More options" on this printer. */
  advanced: boolean;
  /** A PNG of the plate as the person saw it. */
  picture?: Buffer;
}

/** The job was cancelled or removed while its result was on the way. */
class NotWanted extends Error {}

@Injectable()
export class SliceQueue implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown {
  private readonly running = new Map<number, AbortController>();
  private timers: NodeJS.Timeout[] = [];
  private ticking: Promise<void> | null = null;
  private stopped = false;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(SliceProjects) private readonly projects: SliceProjects,
    @Inject(Slicing) private readonly slicing: Slicing,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  private get jobs() {
    return this.store.tables.sliceJobs;
  }

  onModuleInit(): void {
    const every = (ms: number, task: () => Promise<void>) => {
      const timer = setInterval(
        () => void task().catch((error) => this.context.logger.warn?.(`The slice queue failed: ${error}`)),
        ms,
      );
      timer.unref();
      this.timers.push(timer);
    };
    every(TICK_MS, () => this.tick());
    every(HEARTBEAT_MS, () => this.heartbeat());
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  private async stop(): Promise<void> {
    this.stopped = true;
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    const own = [...this.running];
    this.running.clear();
    for (const [id, controller] of own) {
      controller.abort();
      await this.fail(id, failureText('slice_interrupted')).catch(() => undefined);
    }
  }

  private fail(id: number, error: unknown): Promise<number> {
    return this.jobs.update({ id, state: 'running' }, { state: 'failed', slot: null, error });
  }

  /** The newest job of a file for a printer. A cancelled one gives way to the finished one before it. */
  async latest(projectId: number, printerId: number): Promise<SliceJobRow | null> {
    const jobs = await this.jobs.find({
      where: { projectId, printerId },
      orderBy: [{ field: 'id', direction: 'desc' }],
    });
    return jobs.find((job) => job.state !== 'cancelled') ?? jobs[0] ?? null;
  }

  /** The last finished slice of a file for a printer. */
  async lastDone(projectId: number, printerId: number): Promise<SliceJobRow | null> {
    const [job] = await this.jobs.find({
      where: { projectId, printerId, state: 'done' },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 1,
    });
    return job ?? null;
  }

  /** All jobs of these files. */
  async of(projectIds: number[]): Promise<SliceJobRow[]> {
    if (projectIds.length === 0) return [];
    return this.jobs.find({ where: { projectId: { in: projectIds } }, orderBy: [{ field: 'id' }] });
  }

  /** The names of the files that belong to jobs. */
  async artifacts(): Promise<Set<string>> {
    const known = new Set<string>();
    let batch: SliceJobRow[] = [];
    do {
      const where = { id: { gt: batch.at(-1)?.id ?? 0 } };
      batch = await this.jobs.find({ where, orderBy: [{ field: 'id' }], limit: BATCH });
      for (const job of batch) {
        if (job.result) known.add((job.result as JobResult).artifact);
        if (job.picture) known.add(job.picture);
      }
    } while (batch.length === BATCH);
    return known;
  }

  async get(projectId: number, jobId: number): Promise<SliceJobRow> {
    const job = await this.jobs.get(jobId);
    if (!job || job.projectId !== projectId) throw new PrinterFailure('job_missing');
    return job;
  }

  private picturePath(picture: string): string {
    return join(this.projects.folder, `${picture}.picture`);
  }

  /** Queues a slice. A waiting or running one of the file for this printer is replaced. */
  async enqueue({ picture: image, ...request }: SliceRequest): Promise<SliceJobRow> {
    const picture = image ? randomUUID() : null;
    if (image && picture) {
      await mkdir(this.projects.folder, { recursive: true });
      await writeFile(this.picturePath(picture), image);
    }
    try {
      const { projectId, printerId, userId } = request;
      const job = await atomically(this.context.persistence, async (scope) => {
        const queued = await this.jobs.find({ where: { userId, state: { in: ['waiting', 'running'] } } }, { scope });
        // The slice of this file for this printer is replaced, so it does not count.
        const others = queued.filter((item) => item.projectId !== projectId || item.printerId !== printerId);
        if (others.length >= MAX_QUEUED_JOBS_PER_USER) throw new PrinterFailure('too_many_slices');
        await this.remove(
          { projectId, printerId, state: { in: ['waiting', 'running', 'failed', 'cancelled'] } },
          scope,
        );
        return this.jobs.insert({ ...request, state: 'waiting', picture }, { scope });
      });
      void this.tick().catch(() => undefined);
      return job;
    } catch (error) {
      if (picture) await rm(this.picturePath(picture), { force: true });
      throw error;
    }
  }

  /** Cancels and removes jobs with what they made; a kept result stays. */
  async drop(where: PluginStorageWhere<SliceJobRow>): Promise<void> {
    await atomically(this.context.persistence, (scope) => this.remove(where, scope));
  }

  private async remove(where: PluginStorageWhere<SliceJobRow>, scope: PluginTransactionScope): Promise<void> {
    for (const job of await this.jobs.find({ where }, { scope })) {
      await this.jobs.delete({ id: job.id }, { scope });
      scope.afterCommit(async () => {
        this.running.get(job.id)?.abort();
        await this.slicing.removeArtifacts(job.result as JobResult | null);
        if (job.picture) await rm(this.picturePath(job.picture), { force: true });
      });
    }
  }

  async cancel(job: SliceJobRow): Promise<void> {
    const patch = { state: 'cancelled', slot: null };
    if (!(await this.jobs.update({ id: job.id, state: 'waiting' }, patch)))
      await this.jobs.update({ id: job.id, state: 'running' }, patch);
    // Another instance notices at its next heartbeat.
    this.running.get(job.id)?.abort();
  }

  /** Fails silent jobs and starts waiting ones while there is a free slot. */
  tick(): Promise<void> {
    return (this.ticking ??= this.work().finally(() => {
      this.ticking = null;
    }));
  }

  private async work(): Promise<void> {
    if (this.stopped) return;
    const silent = new Date(this.clock().getTime() - SILENT_MS);
    for (const job of await this.jobs.find({ where: { state: 'running', heartbeatAt: { lt: silent } } }))
      if (!this.running.has(job.id)) await this.fail(job.id, failureText('slice_interrupted'));
    const waiting = await this.jobs.find({ where: { state: 'waiting' }, orderBy: [{ field: 'id' }], limit: 20 });
    if (waiting.length === 0) return;
    const { concurrency } = await this.settings.limits();
    for (const job of waiting) if (!(await this.claim(job, concurrency))) return;
  }

  /** False when every slot is taken. */
  private async claim(job: SliceJobRow, concurrency: number): Promise<boolean> {
    for (let slot = 1; slot <= concurrency; slot++) {
      try {
        const claimed = await this.jobs.update(
          { id: job.id, state: 'waiting' },
          { state: 'running', slot, heartbeatAt: this.clock() },
        );
        if (claimed)
          void this.run(job).catch((error) => this.context.logger.warn?.(`Slice ${job.id} got lost: ${error}`));
        return true;
      } catch (error) {
        if (!(error instanceof PluginStorageUniqueViolation)) throw error;
      }
    }
    return false;
  }

  private async run(job: SliceJobRow): Promise<void> {
    const controller = new AbortController();
    this.running.set(job.id, controller);
    try {
      const prepared = await this.slicing.prepare(job);
      // The file may have changed while the slice waited: what is sliced now is what the result is held against.
      const meant = { input: prepared.input, setup: prepared.setup };
      if (!(await this.jobs.update({ id: job.id, state: 'running' }, meant))) return;
      await this.keep(job, prepared, await this.slicing.run(prepared, controller.signal));
    } catch (error) {
      if (controller.signal.aborted || error instanceof NotWanted) return;
      // The sidecar serves somebody else: wait for a turn.
      if (error instanceof SlicerError && error.problem === 'busy') {
        await this.jobs.update({ id: job.id, state: 'running' }, { state: 'waiting', slot: null });
        return;
      }
      if (!(error instanceof PrinterFailure)) this.context.logger.warn?.(`Slice ${job.id} failed: ${reasonOf(error)}`);
      await this.fail(job.id, failureOf(error));
    } finally {
      this.running.delete(job.id);
    }
    void this.tick().catch(() => undefined);
  }

  /** Stores the result in place of the file's earlier one for this printer and finishes the job. */
  private async keep(job: SliceJobRow, prepared: PreparedSlice, result: JobResult): Promise<void> {
    const { project, printer, input, setup } = prepared;
    const preview = job.picture ? await readFile(this.picturePath(job.picture)).catch(() => undefined) : undefined;
    try {
      await this.files.saveResult(
        {
          userId: project.userId,
          projectId: project.id,
          printerId: printer.id,
          name: project.name,
          path: this.slicing.path(result.artifact, 'file'),
          extension: result.extension,
          preview,
          slotMapping: result.slotMapping,
          input,
          setup,
        },
        async (scope) => {
          if ((await this.jobs.get(job.id, { scope }))?.state !== 'running') throw new NotWanted();
        },
        async (scope, file) => {
          await this.jobs.update({ id: job.id }, { state: 'done', slot: null, result, fileId: file.id }, { scope });
          // The one before it has no use any more.
          await this.remove({ projectId: project.id, printerId: printer.id, id: { lt: job.id } }, scope);
        },
      );
    } catch (error) {
      await this.slicing.removeArtifacts(result);
      throw error;
    }
    // The file is kept with the others now.
    await this.slicing.removeArtifacts(result, ['file']);
  }

  async heartbeat(): Promise<void> {
    for (const [id, controller] of this.running) {
      const alive = await this.jobs.update({ id, state: 'running' }, { heartbeatAt: this.clock() });
      // Cancelled or removed through another instance.
      if (!alive) controller.abort();
    }
  }
}

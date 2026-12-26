// The queue of slices, shared by all API instances: a job is claimed by a compare-and-set update into one of the
// unique slots, and its instance keeps it alive. A job that falls silent has lost its instance and fails.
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
  type PluginTransactionScope,
} from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { failureText, PrinterFailure } from '../control/failure';
import { PrinterStore } from '../printers/store';
import type { SliceJobRow, SliceProjectRow } from '../storage';
import { atomically } from './atomically';
import { SlicerError } from './client';
import { MAX_QUEUED_JOBS_PER_USER } from './limits';
import { SliceProjects } from './projects.service';
import { SlicerSettings } from './settings.service';
import { failureOf, SLICING_ERROR, Slicing, type JobResult } from './slice.service';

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

  /** The newest job of a project, if any. */
  async latest(projectId: number): Promise<SliceJobRow | null> {
    return this.jobs.findOne({ where: { projectId }, orderBy: [{ field: 'id', direction: 'desc' }] });
  }

  /** The names of the files that belong to results. */
  async artifacts(): Promise<Set<string>> {
    const known = new Set<string>();
    let batch: SliceJobRow[] = [];
    do {
      const where = { id: { gt: batch.at(-1)?.id ?? 0 } };
      batch = await this.jobs.find({ where, orderBy: [{ field: 'id' }], limit: BATCH });
      for (const job of batch) if (job.result) known.add((job.result as JobResult).artifact);
    } while (batch.length === BATCH);
    return known;
  }

  async get(projectId: number, jobId: number): Promise<SliceJobRow> {
    const job = await this.jobs.get(jobId);
    if (!job || job.projectId !== projectId) throw new PrinterFailure('job_missing');
    return job;
  }

  async saved(jobId: number, fileId: number): Promise<void> {
    await this.jobs.update({ id: jobId }, { fileId });
  }

  async savedCopy(job: SliceJobRow, userId: number, fileId: number): Promise<void> {
    const result = job.result as JobResult;
    await this.jobs.update({ id: job.id }, { result: { ...result, copies: { ...result.copies, [userId]: fileId } } });
  }

  /** Queues a slice of the project as it is stored. Older results of the project are dropped. */
  async enqueue(project: SliceProjectRow, userId: number): Promise<SliceJobRow> {
    await this.projects.touch(project);
    const input = await this.slicing.inputOf(project);
    const job = await atomically(this.context.persistence, async (scope) => {
      const queued = await this.jobs.find({ where: { userId, state: { in: ['waiting', 'running'] } } }, { scope });
      // The slices of this project are replaced, so they do not count.
      if (queued.filter((item) => item.projectId !== project.id).length >= MAX_QUEUED_JOBS_PER_USER)
        throw new PrinterFailure('too_many_slices');
      await this.remove(project.id, scope);
      return this.jobs.insert(
        { projectId: project.id, printerId: project.printerId, userId, state: 'waiting', input },
        { scope },
      );
    });
    void this.tick().catch(() => undefined);
    return job;
  }

  /** Cancels and removes the jobs of a project with their results. */
  async drop(projectId: number): Promise<void> {
    await atomically(this.context.persistence, (scope) => this.remove(projectId, scope));
  }

  private async remove(projectId: number, scope: PluginTransactionScope): Promise<void> {
    for (const job of await this.jobs.find({ where: { projectId } }, { scope })) {
      await this.jobs.delete({ id: job.id }, { scope });
      scope.afterCommit(async () => {
        this.running.get(job.id)?.abort();
        await this.slicing.removeArtifacts(job.result as JobResult | null);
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
      const prepared = await this.slicing.prepare(job.projectId);
      // The project may have changed while the slice waited: what is sliced now is what the result is held against.
      if (!(await this.jobs.update({ id: job.id, state: 'running' }, { input: prepared.input }))) return;
      const result = await this.slicing.run(prepared, controller.signal);
      const stored = await this.jobs.update({ id: job.id, state: 'running' }, { state: 'done', slot: null, result });
      if (!stored) await this.slicing.removeArtifacts(result);
    } catch (error) {
      if (controller.signal.aborted) return;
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

  async heartbeat(): Promise<void> {
    for (const [id, controller] of this.running) {
      const alive = await this.jobs.update({ id, state: 'running' }, { heartbeatAt: this.clock() });
      // Cancelled or removed through another instance.
      if (!alive) controller.abort();
    }
  }
}

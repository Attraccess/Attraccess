// Runs the heavy tasks in worker threads: a model or a sliced file must neither hold up nor end the whole server. A
// worker has its own memory limit and is ended when it takes too long.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { ZipLimitError } from '../../files/zip';
import { ModelError, type ModelErrorCode } from '../mesh/types';
import { HEAVY_TASKS, type HeavyInput, type HeavyResult, type HeavyTask } from './tasks';

export interface WorkerTask {
  task: HeavyTask;
  input: unknown;
}

export type WorkerAnswer =
  { ok: true; result: unknown } | { ok: false; model?: ModelErrorCode; zipLimit: boolean; message: string };

/** The task needed more memory or time than one may take. */
export class HeavyLimitError extends Error {}

const MAX_WORKERS = 2;
const HEAP_MB = 1536;
const MINUTE = 60_000;
const TIME_LIMITS: Record<HeavyTask, number> = {
  parse: 2 * MINUTE,
  extents: MINUTE,
  display: MINUTE,
  plate: 3 * MINUTE,
  toolpath: 5 * MINUTE,
};

/** Built next to the plugin's bundle; without it, as in tests of the sources, tasks run in this thread. */
const WORKER_FILE = join(__dirname, 'slicer-worker.js');

let busy = 0;
const queue: (() => void)[] = [];

async function turn(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (busy < MAX_WORKERS) {
    busy += 1;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const start = () => {
      signal?.removeEventListener('abort', leave);
      resolve();
    };
    const leave = () => {
      queue.splice(queue.indexOf(start), 1);
      reject(signal?.reason);
    };
    queue.push(start);
    signal?.addEventListener('abort', leave, { once: true });
  });
}

function release(): void {
  const next = queue.shift();
  // The next one takes over the place.
  if (next) next();
  else busy -= 1;
}

function errorOf(answer: Extract<WorkerAnswer, { ok: false }>): Error {
  if (answer.model) return new ModelError(answer.model);
  return answer.zipLimit ? new ZipLimitError() : new Error(answer.message);
}

export interface WorkerOptions {
  file?: string;
  heapMb?: number;
  timeLimitMs?: number;
}

export function inWorker(
  work: WorkerTask,
  signal?: AbortSignal,
  { file = WORKER_FILE, heapMb = HEAP_MB, timeLimitMs = TIME_LIMITS[work.task] }: WorkerOptions = {},
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, { workerData: work, resourceLimits: { maxOldGenerationSizeMb: heapMb } });
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.removeAllListeners();
      // An error after this one would otherwise count as unhandled.
      worker.on('error', () => undefined);
      void worker.terminate();
      settle();
    };
    const abort = () => end(() => reject(signal?.reason));
    const timer = setTimeout(() => end(() => reject(new HeavyLimitError('took too long'))), timeLimitMs);
    signal?.addEventListener('abort', abort, { once: true });
    worker.once('message', (answer: WorkerAnswer) =>
      end(() => (answer.ok === true ? resolve(answer.result) : reject(errorOf(answer)))),
    );
    worker.once('error', (error: NodeJS.ErrnoException) =>
      end(() => reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new HeavyLimitError('out of memory') : error)),
    );
    worker.once('exit', (code) => end(() => reject(new Error(`The worker ended with code ${code}`))));
  });
}

export async function runHeavy<T extends HeavyTask>(
  task: T,
  input: HeavyInput<T>,
  signal?: AbortSignal,
): Promise<HeavyResult<T>> {
  await turn(signal);
  try {
    signal?.throwIfAborted();
    if (existsSync(WORKER_FILE)) return (await inWorker({ task, input }, signal)) as HeavyResult<T>;
    return (await HEAVY_TASKS[task](input as never)) as HeavyResult<T>;
  } finally {
    release();
  }
}

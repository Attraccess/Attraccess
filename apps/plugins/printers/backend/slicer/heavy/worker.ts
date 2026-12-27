// The entry of the worker thread: one task, one answer. Bundled as `slicer-worker.js` next to the plugin.
import { parentPort, workerData } from 'node:worker_threads';
import { ZipLimitError } from '../../files/zip';
import { ModelError } from '../mesh/types';
import type { WorkerAnswer, WorkerTask } from './run';
import { HEAVY_TASKS } from './tasks';

const problemOf = (error: unknown): Extract<WorkerAnswer, { ok: false }> => ({
  ok: false,
  model: error instanceof ModelError ? error.code : undefined,
  zipLimit: error instanceof ZipLimitError,
  message: error instanceof Error ? error.message : String(error),
});

async function main({ task, input }: WorkerTask): Promise<void> {
  try {
    const result = await HEAVY_TASKS[task](input as never);
    // Bytes move to the other thread instead of being copied.
    const bytes = result instanceof Uint8Array && result.byteLength === result.buffer.byteLength ? [result.buffer] : [];
    parentPort?.postMessage({ ok: true, result } satisfies WorkerAnswer, bytes as ArrayBuffer[]);
  } catch (error) {
    parentPort?.postMessage(problemOf(error));
  }
}

void main(workerData as WorkerTask);

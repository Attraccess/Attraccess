import { Worker } from 'worker_threads';

/** What the model's thread needs: where the model and the runtime are, and what the model must hash to. */
export interface FocusWorkerData {
  modelPath: string;
  sha256: string;
  /** Module name or absolute path of the runtime (onnxruntime-node). */
  runtime: string;
  /** A file path the runtime is resolved from, as `require` would from that file. */
  resolveFrom: string;
  sessionOptions: Record<string, unknown>;
}

/**
 * The model's thread, as plain CommonJS: it is started from this string (`eval`), so webpack never rewrites its
 * `require` calls, and it runs the same in the bundle and under Jest. The runtime's `session.run` is one synchronous
 * native call; on a thread of its own it does not stall the server's sockets.
 */
const SOURCE = `
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');

const message = (error) => String((error && error.message) || error);

async function load() {
  const bytes = readFileSync(workerData.modelPath);
  if (createHash('sha256').update(bytes).digest('hex') !== workerData.sha256) throw new Error('model file changed');
  const ort = createRequire(workerData.resolveFrom)(workerData.runtime);
  const session = await ort.InferenceSession.create(bytes, workerData.sessionOptions);
  return { ort, session };
}

load().then(
  ({ ort, session }) => {
    parentPort.on('message', async ({ input, side }) => {
      try {
        const tensor = new ort.Tensor('float32', input, [1, 3, side, side]);
        const output = await session.run({ [session.inputNames[0]]: tensor });
        const map = Float32Array.from(output[session.outputNames[0]].data);
        parentPort.postMessage({ map }, [map.buffer]);
      } catch (error) {
        parentPort.postMessage({ error: message(error) });
      }
    });
    parentPort.postMessage({ ready: true });
  },
  (error) => parentPort.postMessage({ failed: message(error) }),
);
`;

interface Reply {
  ready?: true;
  failed?: string;
  map?: Float32Array;
  error?: string;
}

/**
 * One thread holding the model. It answers one picture at a time. Stopping it while the runtime works (loading or
 * running) aborts the whole process, so {@link terminate} is only for a thread that is {@link busy | not busy}.
 */
export class FocusWorker {
  /** Settles once the model is loaded; rejects when it cannot load, also after `loadTimeoutMs`. */
  readonly ready: Promise<void>;
  private readonly thread: Worker;
  private busyUntil: Promise<void>;
  private pending?: { resolve: (map: Float32Array) => void; reject: (error: Error) => void };
  private loading = true;
  private exited?: Error;

  constructor(data: FocusWorkerData, loadTimeoutMs: number) {
    // Referenced while it is inside the runtime (loading or looking), so a server that ends on its own waits for the
    // native call to return: ending the thread inside it aborts the process. Unreferenced when idle.
    this.thread = new Worker(SOURCE, { eval: true, workerData: data });
    let loaded!: () => void;
    let notLoaded!: (error: Error) => void;
    this.ready = new Promise<void>((resolve, reject) => {
      loaded = resolve;
      notLoaded = reject;
    });
    this.ready.catch(() => undefined);
    const timer = setTimeout(
      () => notLoaded(new Error(`the model did not load within ${loadTimeoutMs} ms`)),
      loadTimeoutMs,
    );
    timer.unref();
    // Busy until it answers, whether it loaded or not: a thread inside the runtime must not be stopped.
    this.busyUntil = new Promise<void>((settle) => {
      const done = () => {
        this.loading = false;
        clearTimeout(timer);
        this.thread.unref();
        settle();
      };
      this.thread.on('message', (reply: Reply) => {
        if (this.loading) {
          done();
          if (reply.ready) loaded();
          else notLoaded(new Error(reply.failed ?? 'the model did not load'));
          return;
        }
        const pending = this.pending;
        this.pending = undefined;
        if (!pending) return;
        if (reply.map) pending.resolve(reply.map);
        else pending.reject(new Error(reply.error ?? 'the model gave no answer'));
      });
      this.thread.on('error', (error: Error) => this.stopped(error, done, notLoaded));
      this.thread.on('exit', (code) =>
        this.stopped(new Error(`the model's thread stopped (${code})`), done, notLoaded),
      );
    });
  }

  /** Loading the model or looking at a picture. */
  get busy(): boolean {
    return this.exited === undefined && (this.loading || this.pending !== undefined);
  }

  /** Settles when the thread is no longer busy. */
  whenIdle(): Promise<void> {
    return this.busyUntil;
  }

  /** The saliency map of a planar float picture of `side` squared; rejects when the model fails or the thread ends. */
  run(input: Float32Array, side: number): Promise<Float32Array> {
    if (this.exited) return Promise.reject(this.exited);
    if (this.busy) return Promise.reject(new Error('the model is busy'));
    const answer = new Promise<Float32Array>((resolve, reject) => {
      this.pending = { resolve, reject };
    });
    this.thread.ref();
    this.busyUntil = answer.then(
      () => this.thread.unref(),
      () => this.thread.unref(),
    );
    this.thread.postMessage({ input, side }, [input.buffer as ArrayBuffer]);
    return answer;
  }

  /** Whether the thread has ended (crashed or stopped). */
  get gone(): boolean {
    return this.exited !== undefined;
  }

  /** Stops a thread that is not busy. */
  async terminate(): Promise<void> {
    if (this.busy) throw new Error('the model is busy');
    this.exited ??= new Error('the model was unloaded');
    await this.thread.terminate();
  }

  private stopped(error: Error, done: () => void, notLoaded: (error: Error) => void): void {
    if (this.exited) return;
    this.exited = error;
    notLoaded(error);
    done();
    const pending = this.pending;
    this.pending = undefined;
    pending?.reject(error);
  }
}

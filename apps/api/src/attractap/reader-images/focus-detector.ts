import { existsSync } from 'fs';
import { join } from 'path';
import { BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { limitConcurrency } from '../../resources/forms/images/form-image-processor';
import type { FocusBox } from './crop';
import { FOCUS_MODEL_SIZE, focusBoxFromMap, modelInput } from './focus-box';
import { FocusWorker, type FocusWorkerData } from './focus-worker';

/** SHA-256 of the vendored model, see apps/api/src/assets/models/u2netp/README.md. */
export const U2NETP_SHA256 = '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8';
/** One look at a loaded model may take this long; the reader then gets the centre crop. */
export const FOCUS_TIMEOUT_MS = 5000;
/** Loading the runtime and the model may take this long, once per load. */
export const FOCUS_LOAD_TIMEOUT_MS = 30_000;
/** The model is unloaded after this long without a picture, which frees its memory; it loads again when needed. */
export const FOCUS_IDLE_UNLOAD_MS = 2 * 60_000;
/** On shutdown, a picture the model is looking at gets this long to finish. */
const SHUTDOWN_WAIT_MS = 10_000;
const MAX_INPUT_PIXELS = 50_000_000;
/** The same warning is logged once in this time. */
const WARNING_INTERVAL_MS = 10 * 60_000;

// In the webpack bundle __dirname is the dist root (assets copied next to main.js); under Jest it is this folder.
const MODEL_DIRECTORY =
  [join(__dirname, 'assets', 'models', 'u2netp'), join(__dirname, '..', '..', 'assets', 'models', 'u2netp')].find(
    existsSync,
  ) ?? join(__dirname, 'assets', 'models', 'u2netp');

/** Where the model's thread finds what it loads. The runtime resolves from here like the server's own packages. */
export const FOCUS_RUNTIME: FocusWorkerData = {
  modelPath: join(MODEL_DIRECTORY, 'u2netp.onnx'),
  sha256: U2NETP_SHA256,
  runtime: 'onnxruntime-node',
  resolveFrom: join(__dirname, 'main.js'),
  // Without the memory arena the loaded model takes about 140 MB instead of 600 MB.
  sessionOptions: { intraOpNumThreads: 2, enableCpuMemArena: false, graphOptimizationLevel: 'all' },
};

type Answer = (box: FocusBox | null | undefined) => void;

/**
 * Finds the main object of a picture with U²-Netp (a saliency model, 4.6 MB, CPU only), so the reader's crops keep
 * it in view. The model runs on a thread of its own, loaded on first use and unloaded when idle; one picture is looked
 * at at a time. Where the runtime cannot load, the model fails or takes too long, the answer is `undefined` and the
 * caller crops from the centre: the model never fails what depends on it.
 */
@Injectable()
export class FocusDetector implements BeforeApplicationShutdown {
  private readonly logger = new Logger(FocusDetector.name);
  private readonly slot = limitConcurrency(1);
  private readonly warned = new Map<string, number>();
  /** Callers waiting for the slot. */
  private readonly waiting = new Set<Answer>();
  // Fields, not constants, so the specs can point them elsewhere.
  private runtime: FocusWorkerData = FOCUS_RUNTIME;
  private timeoutMs = FOCUS_TIMEOUT_MS;
  private loadTimeoutMs = FOCUS_LOAD_TIMEOUT_MS;
  private idleUnloadMs = FOCUS_IDLE_UNLOAD_MS;
  private worker?: FocusWorker;
  /** Why the model cannot load; it stays so until the server restarts. */
  private unavailable?: string;
  /** A look took longer than the timeout and still holds the model. */
  private overdue = false;
  private idleTimer?: NodeJS.Timeout;
  private closed = false;

  /** The box of the main object; null when nothing stands out; undefined when the model could not tell. */
  detect(file: Buffer): Promise<FocusBox | null | undefined> {
    if (this.closed || this.unavailable !== undefined) return Promise.resolve(undefined);
    if (this.overdue) {
      this.warn(`still looking at a picture that took longer than ${this.timeoutMs} ms`);
      return Promise.resolve(undefined);
    }
    return new Promise((resolve) => {
      let answered = false;
      const answer: Answer = (box) => {
        if (answered) return;
        answered = true;
        this.waiting.delete(answer);
        resolve(box);
      };
      this.waiting.add(answer);
      void this.slot(async () => {
        this.waiting.delete(answer);
        // Given up while waiting: a look before it took too long.
        if (!answered) await this.look(file, answer);
      });
    });
  }

  /** Waits (a while) for a picture the model is looking at, then stops its thread. */
  async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    clearTimeout(this.idleTimer);
    const worker = this.worker;
    if (!worker) return;
    if (worker.busy) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        worker.whenIdle(),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, SHUTDOWN_WAIT_MS);
        }),
      ]);
      clearTimeout(timer);
    }
    // Stopping the thread inside the runtime would abort the process; it ends with it instead.
    // Its thread stays referenced while busy: the process ends once the native call has returned.
    if (worker.busy) return this.logger.warn('The model is still looking at a picture; the server ends after it');
    this.worker = undefined;
    await worker.terminate();
  }

  /** Holds the slot until the model has answered, also when the caller got its answer at the timeout. */
  private async look(file: Buffer, answer: Answer): Promise<void> {
    clearTimeout(this.idleTimer);
    try {
      const input = await pictureInput(file);
      const worker = await this.loadedWorker();
      const timer = setTimeout(() => {
        this.overdue = true;
        this.warn(`took longer than ${this.timeoutMs} ms`);
        answer(undefined);
        for (const other of [...this.waiting]) other(undefined);
      }, this.timeoutMs);
      try {
        answer(focusBoxFromMap(await worker.run(input, FOCUS_MODEL_SIZE)));
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      this.warn((error as Error).message);
      answer(undefined);
    } finally {
      this.overdue = false;
      this.unloadWhenIdle();
    }
  }

  /** A runtime or model that failed to load stays failed until the server restarts. */
  private async loadedWorker(): Promise<FocusWorker> {
    if (this.unavailable !== undefined) throw new Error(this.unavailable);
    // A look already under way when the server shuts down starts no thread: shutdown has stopped the last one.
    if (this.closed) throw new Error('the server is shutting down');
    if (this.worker?.gone) this.worker = undefined;
    const worker = (this.worker ??= new FocusWorker(this.runtime, this.loadTimeoutMs));
    try {
      await worker.ready;
      return worker;
    } catch (error) {
      this.unavailable = (error as Error).message;
      this.worker = undefined;
      // Stopped once the runtime is done with it: a thread still loading must not be stopped.
      void worker.whenIdle().then(() => (worker.gone ? undefined : worker.terminate()));
      throw error;
    }
  }

  private unloadWhenIdle(): void {
    clearTimeout(this.idleTimer);
    if (!this.worker || this.closed) return;
    this.idleTimer = setTimeout(() => {
      const worker = this.worker;
      if (!worker || worker.busy) return;
      this.worker = undefined;
      void worker.terminate();
    }, this.idleUnloadMs);
    this.idleTimer.unref();
  }

  private warn(reason: string): void {
    const now = Date.now();
    if (now - (this.warned.get(reason) ?? 0) < WARNING_INTERVAL_MS) return;
    this.warned.set(reason, now);
    this.logger.warn(`Cannot find the main object of a resource picture, cropping from the centre: ${reason}`);
  }
}

/** The upright picture as the model sees it. */
async function pictureInput(file: Buffer): Promise<Float32Array> {
  const { data } = await sharp(file, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .resize(FOCUS_MODEL_SIZE, FOCUS_MODEL_SIZE, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return modelInput(data);
}

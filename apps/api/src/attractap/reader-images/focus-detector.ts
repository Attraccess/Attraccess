import { createHash } from 'crypto';
import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { limitConcurrency } from '../../resources/forms/images/form-image-processor';
import type { FocusBox } from './crop';
import { FOCUS_MODEL_SIZE, focusBoxFromMap, modelInput } from './focus-box';

/** SHA-256 of the vendored model, see apps/api/src/assets/models/u2netp/README.md. */
export const U2NETP_SHA256 = '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8';
/** One look at a picture may take this long; the reader then gets the centre crop. */
export const FOCUS_TIMEOUT_MS = 5000;
const MAX_INPUT_PIXELS = 50_000_000;
/** The same warning is logged once in this time. */
const WARNING_INTERVAL_MS = 10 * 60_000;

// In the webpack bundle __dirname is the dist root (assets copied next to main.js); under Jest it is this folder.
const MODEL_DIRECTORY =
  [join(__dirname, 'assets', 'models', 'u2netp'), join(__dirname, '..', '..', 'assets', 'models', 'u2netp')].find(
    existsSync,
  ) ?? join(__dirname, 'assets', 'models', 'u2netp');

type Ort = typeof import('onnxruntime-node');
interface Session {
  ort: Ort;
  session: import('onnxruntime-node').InferenceSession;
}

/**
 * Finds the main object of a picture with U²-Netp (a saliency model, 4.6 MB, CPU only), so the reader's crops keep
 * it in view. The model and the runtime load on first use and stay loaded; one picture is looked at at a time. Where
 * the runtime cannot load, the model fails or takes too long, the answer is `undefined` and the caller crops from the
 * centre: the model never fails what depends on it.
 */
@Injectable()
export class FocusDetector {
  private readonly logger = new Logger(FocusDetector.name);
  private readonly slot = limitConcurrency(1);
  private loaded?: Promise<Session>;
  private readonly warned = new Map<string, number>();

  /** The box of the main object; null when nothing stands out; undefined when the model could not tell. */
  async detect(file: Buffer): Promise<FocusBox | null | undefined> {
    try {
      return await this.slot(() => this.withTimeout(this.run(file)));
    } catch (error) {
      this.warn((error as Error).message);
      return undefined;
    }
  }

  private withTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`took longer than ${FOCUS_TIMEOUT_MS} ms`)), FOCUS_TIMEOUT_MS);
    });
    // The work cannot be cancelled; its late result is dropped.
    work.catch(() => undefined);
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  private async run(file: Buffer): Promise<FocusBox | null> {
    const { ort, session } = await this.load();
    const { data } = await sharp(file, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .resize(FOCUS_MODEL_SIZE, FOCUS_MODEL_SIZE, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const input = new ort.Tensor('float32', modelInput(data), [1, 3, FOCUS_MODEL_SIZE, FOCUS_MODEL_SIZE]);
    const output = await session.run({ [session.inputNames[0]]: input });
    return focusBoxFromMap(output[session.outputNames[0]].data as Float32Array);
  }

  /** A runtime or model that failed to load stays failed until the server restarts. */
  private load(): Promise<Session> {
    this.loaded ??= (async () => {
      const bytes = await readFile(join(MODEL_DIRECTORY, 'u2netp.onnx'));
      if (createHash('sha256').update(bytes).digest('hex') !== U2NETP_SHA256) throw new Error('model file changed');
      // Loaded here and not at the top: a platform without the native library must not stop the server.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ort = require('onnxruntime-node') as Ort;
      const session = await ort.InferenceSession.create(bytes, { intraOpNumThreads: 2, graphOptimizationLevel: 'all' });
      return { ort, session };
    })();
    return this.loaded;
  }

  private warn(reason: string): void {
    const now = Date.now();
    if (now - (this.warned.get(reason) ?? 0) < WARNING_INTERVAL_MS) return;
    this.warned.set(reason, now);
    this.logger.warn(`Cannot find the main object of a resource picture, cropping from the centre: ${reason}`);
  }
}

import { readFileSync } from 'fs';
import { join } from 'path';
import sharp from 'sharp';
import type { FocusBox } from './crop';
import { FOCUS_RUNTIME, FocusDetector } from './focus-detector';
import type { FocusWorker, FocusWorkerData } from './focus-worker';

const picture = (name: string) => readFileSync(join(__dirname, 'test-pictures', name));
const FAKE_RUNTIME = join(__dirname, '..', '..', 'test', 'fake-onnxruntime.cjs');
/** The middle quarter, as the fake runtime marks it. */
const MIDDLE: FocusBox = { x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Each edge of the box lies within `tolerance` (a share of the picture) of the object's edge. */
function expectAround(box: FocusBox | null | undefined, object: FocusBox, tolerance = 0.02) {
  expect(box).toBeTruthy();
  for (const edge of ['x0', 'y0', 'x1', 'y1'] as const) {
    expect(Math.abs((box as FocusBox)[edge] - object[edge])).toBeLessThanOrEqual(tolerance);
  }
}

describe('FocusDetector with U²-Netp on the CPU', () => {
  // One model for the suite: loading it takes a while.
  const detector = new FocusDetector();
  let warn: jest.SpyInstance;
  beforeAll(() => {
    // Accuracy is tested here, not speed: a busy machine needs longer than the 5 s of production.
    detector['timeoutMs'] = 25_000;
    warn = jest.spyOn(detector['logger'], 'warn').mockImplementation();
  });
  afterAll(() => detector.beforeApplicationShutdown());

  it('finds an object at the left of a landscape picture', async () => {
    // The machine fills x 57..283 and y 147..402 of 640 x 480.
    expectAround(await detector.detect(picture('machine-left.jpg')), {
      x0: 57 / 640,
      y0: 147 / 480,
      x1: 283 / 640,
      y1: 402 / 480,
    });
  }, 30_000);

  it('finds an object at the bottom right of a portrait picture', async () => {
    // x 227..443 and y 327..582 of 480 x 640.
    expectAround(await detector.detect(picture('machine-bottom-right.jpg')), {
      x0: 227 / 480,
      y0: 327 / 640,
      x1: 443 / 480,
      y1: 582 / 640,
    });
  }, 30_000);

  it('finds nothing in a plain picture', async () => {
    const grey = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#808080' } })
      .jpeg()
      .toBuffer();
    await expect(detector.detect(grey)).resolves.toBeNull();
  }, 30_000);

  it('keeps the server responsive while the model looks at a picture', async () => {
    // Loaded first: only the run itself is watched.
    await detector.detect(picture('machine-left.jpg'));
    const worker = detector['worker'] as FocusWorker;
    const run = worker.run.bind(worker);
    let ticks = 0;
    let ticksDuringRun = 0;
    const spy = jest.spyOn(worker, 'run').mockImplementation(async (...input) => {
      const before = ticks;
      const map = await run(...input);
      ticksDuringRun = ticks - before;
      return map;
    });
    const ticker = setInterval(() => ticks++, 5);
    try {
      await detector.detect(picture('machine-left.jpg'));
    } finally {
      clearInterval(ticker);
      spy.mockRestore();
    }
    // A run takes about 0.5 s; on the server's own thread no tick could come in that time. Ticks are counted, not the
    // gaps between them measured: a busy machine may hold up the server for long, but it slows the run down as well.
    expect(ticksDuringRun).toBeGreaterThanOrEqual(5);
  }, 30_000);

  it('answers undefined, once warned, for what is no picture', async () => {
    warn.mockClear();
    await expect(detector.detect(Buffer.from('not a picture'))).resolves.toBeUndefined();
    await expect(detector.detect(Buffer.from('not a picture'))).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('FocusDetector when the model cannot help', () => {
  let detector: FocusDetector;
  let warn: jest.SpyInstance;
  const use = (runtime: Partial<FocusWorkerData> & { fake?: { runMs: number } }) => {
    detector['runtime'] = { ...FOCUS_RUNTIME, ...runtime };
  };
  const worker = () => detector['worker'] as FocusWorker;

  beforeEach(() => {
    detector = new FocusDetector();
    warn = jest.spyOn(detector['logger'], 'warn').mockImplementation();
  });
  afterEach(() => detector.beforeApplicationShutdown());

  it('answers undefined, warned once, when the runtime cannot load', async () => {
    use({ runtime: join(__dirname, 'no-such-runtime.cjs') });
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('no-such-runtime');
    expect(detector['worker']).toBeUndefined();
  });

  it('answers undefined, warned once, when the model file is not the vendored one', async () => {
    use({ runtime: FAKE_RUNTIME, sha256: '0'.repeat(64) });
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('model file changed');
  });

  it('answers undefined at the timeout, keeps the model to itself until it is done, then works again', async () => {
    use({ runtime: FAKE_RUNTIME, fake: { runMs: 800 } });
    // Loaded first: the timeout starts with the run, not with the load.
    detector['timeoutMs'] = 5000;
    await detector.detect(picture('machine-left.jpg'));
    detector['timeoutMs'] = 100;
    const run = jest.spyOn(worker(), 'run');

    const started = Date.now();
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
    expect(Date.now() - started).toBeLessThan(600);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('took longer than 100 ms'));
    // The run goes on: nobody else gets the model meanwhile, and nobody waits for it.
    expect(worker().busy).toBe(true);
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);

    await worker().whenIdle();
    detector['timeoutMs'] = 5000;
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toEqual(MIDDLE);
    expect(run).toHaveBeenCalledTimes(2);
  }, 30_000);

  it('answers callers waiting behind a run that took too long', async () => {
    use({ runtime: FAKE_RUNTIME, fake: { runMs: 600 } });
    detector['timeoutMs'] = 5000;
    await detector.detect(picture('machine-left.jpg'));
    detector['timeoutMs'] = 100;
    const answers = await Promise.all([
      detector.detect(picture('machine-left.jpg')),
      detector.detect(picture('machine-bottom-right.jpg')),
    ]);
    expect(answers).toEqual([undefined, undefined]);
    await worker().whenIdle();
  }, 30_000);

  it('unloads the model when idle and loads it again when needed', async () => {
    use({ runtime: FAKE_RUNTIME });
    detector['idleUnloadMs'] = 50;
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toEqual(MIDDLE);
    const first = worker();
    await sleep(150);
    expect(detector['worker']).toBeUndefined();
    expect(first.gone).toBe(true);
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toEqual(MIDDLE);
    expect(worker()).not.toBe(first);
  }, 30_000);

  it('starts no thread for a look already under way when shutdown begins', async () => {
    use({ runtime: FAKE_RUNTIME });
    // Shut down while the picture is still being prepared, before the model is loaded.
    const answer = detector.detect(picture('machine-left.jpg'));
    await detector.beforeApplicationShutdown();
    await expect(answer).resolves.toBeUndefined();
    expect(detector['worker']).toBeUndefined();
  }, 30_000);

  it('waits for a run on shutdown, then stops the thread and answers nothing more', async () => {
    use({ runtime: FAKE_RUNTIME, fake: { runMs: 300 } });
    const answer = detector.detect(picture('machine-left.jpg'));
    // Until the thread is loaded and running.
    while (!detector['worker']?.busy || detector['worker']['loading']) await sleep(5);
    const running = worker();
    await detector.beforeApplicationShutdown();
    expect(running.busy).toBe(false);
    expect(running.gone).toBe(true);
    await expect(answer).resolves.toEqual(MIDDLE);
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
  }, 30_000);
});

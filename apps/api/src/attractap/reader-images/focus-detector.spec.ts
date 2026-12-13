/**
 * @jest-environment <rootDir>/src/test/native-arrays-environment.cjs
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import type { FocusBox } from './crop';
import { FOCUS_TIMEOUT_MS, FocusDetector } from './focus-detector';

const picture = (name: string) => readFileSync(join(__dirname, 'test-pictures', name));

describe('FocusDetector (U²-Netp on the CPU)', () => {
  it('finds an object at the left of a landscape picture', async () => {
    // The machine fills x 60..280 and y 150..400 of 640 x 480.
    const box = await new FocusDetector().detect(picture('machine-left.jpg'));
    expect(box).toBeTruthy();
    expect((box as FocusBox).x0).toBeLessThan(0.2);
    expect((box as FocusBox).x1).toBeGreaterThan(0.3);
    expect((box as FocusBox).x1).toBeLessThan(0.6);
    expect((box as FocusBox).y0).toBeGreaterThan(0.2);
    expect((box as FocusBox).y1).toBeLessThan(0.95);
  }, 30_000);

  it('finds an object at the bottom right of a portrait picture', async () => {
    // x 230..440 and y 330..580 of 480 x 640.
    const box = await new FocusDetector().detect(picture('machine-bottom-right.jpg'));
    expect(box).toBeTruthy();
    expect((box as FocusBox).x0).toBeGreaterThan(0.3);
    expect((box as FocusBox).y0).toBeGreaterThan(0.4);
    expect((box as FocusBox).x1).toBeGreaterThan(0.8);
    expect((box as FocusBox).y1).toBeGreaterThan(0.8);
  }, 30_000);

  it('answers undefined, once warned, for what is no picture', async () => {
    const detector = new FocusDetector();
    const warn = jest.spyOn(detector['logger'], 'warn').mockImplementation();
    await expect(detector.detect(Buffer.from('not a picture'))).resolves.toBeUndefined();
    await expect(detector.detect(Buffer.from('not a picture'))).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  }, 30_000);

  it('answers undefined when the runtime cannot load', async () => {
    const detector = new FocusDetector();
    jest.spyOn(detector['logger'], 'warn').mockImplementation();
    detector['loaded'] = Promise.reject(new Error('libonnxruntime.so.1: cannot open shared object file'));
    detector['loaded'].catch(() => undefined);
    await expect(detector.detect(picture('machine-left.jpg'))).resolves.toBeUndefined();
  });

  it('gives up after the timeout', async () => {
    jest.useFakeTimers();
    try {
      const detector = new FocusDetector();
      jest.spyOn(detector['logger'], 'warn').mockImplementation();
      detector['loaded'] = new Promise(() => undefined);
      const answer = detector.detect(picture('machine-left.jpg'));
      await jest.advanceTimersByTimeAsync(FOCUS_TIMEOUT_MS + 1);
      await expect(answer).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});

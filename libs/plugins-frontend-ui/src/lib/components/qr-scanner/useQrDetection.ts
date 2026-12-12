import { type RefObject, useEffect, useEffectEvent } from 'react';
import { decodeFrame, prepareDecoder } from './decodeFrame';
import { sharpen } from './sharpen';
import type { FoundCode, FrameSize, Point } from './types';

/** Shortest pause between two frames. Slow devices pause as long as the last frame took, so the page stays responsive. */
const PAUSE_MS = 60;

/** A single frame may fail to decode; this many in a row mean that the decoder does not work here. */
const MAX_FAILURES = 10;

/** The second look enlarges the middle of the picture this much. */
const ZOOM = 2;

/** Reads the whole picture, and when that shows no code, its middle enlarged and sharpened: for small or blurred codes. */
async function findCodes(video: HTMLVideoElement, context: CanvasRenderingContext2D, { width, height }: FrameSize) {
  context.drawImage(video, 0, 0);
  const codes = await decodeFrame(context.getImageData(0, 0, width, height));
  if (codes.length > 0) return codes;
  // Lets the page paint and handle input: each of the two looks keeps the browser busy.
  await new Promise((resolve) => setTimeout(resolve));

  const part = { width: width / ZOOM, height: height / ZOOM };
  const left = (width - part.width) / 2;
  const top = (height - part.height) / 2;
  context.drawImage(video, left, top, part.width, part.height, 0, 0, width, height);
  const closeUp = context.getImageData(0, 0, width, height);
  sharpen(closeUp);
  const inFrame = ({ x, y }: Point): Point => ({ x: left + x / ZOOM, y: top + y / ZOOM });
  return (await decodeFrame(closeUp)).map(({ text, corners: [a, b, c, d] }): FoundCode => ({
    text,
    corners: [inFrame(a), inFrame(b), inFrame(c), inFrame(d)],
  }));
}

/**
 * Looks for QR codes in the playing video, frame after frame, while `active`. `onFrame` also reports frames without a
 * code; `onFailed` says that the decoder could not be loaded or does not work, and ends the search.
 */
export function useQrDetection(
  video: RefObject<HTMLVideoElement | null>,
  active: boolean,
  handlers: Readonly<{ onFrame: (codes: FoundCode[], size: FrameSize) => void; onFailed: () => void }>,
) {
  const onFrame = useEffectEvent(handlers.onFrame);
  const onFailed = useEffectEvent(handlers.onFailed);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });

    let failures = 0;

    const look = async () => {
      const started = performance.now();
      let show: (() => void) | undefined;
      const element = video.current;
      if (context && element && element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && element.videoWidth > 0) {
        const size = { width: element.videoWidth, height: element.videoHeight };
        if (canvas.width !== size.width || canvas.height !== size.height) Object.assign(canvas, size);
        try {
          const codes = await findCodes(element, context, size);
          failures = 0;
          show = () => onFrame(codes, size);
        } catch {
          failures += 1;
        }
      }
      if (stopped) return;
      if (failures >= MAX_FAILURES) {
        onFailed();
        return;
      }
      timer = setTimeout(look, Math.max(PAUSE_MS, performance.now() - started));
      // Last, so that an error in the caller's own check neither ends the search nor looks like a broken decoder.
      show?.();
    };
    prepareDecoder().then(
      () => !stopped && look(),
      () => !stopped && onFailed(),
    );

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, video]);
}

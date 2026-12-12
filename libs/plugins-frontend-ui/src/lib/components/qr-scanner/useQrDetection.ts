import { type RefObject, useEffect, useEffectEvent } from 'react';
import { decodeFrame } from './decodeFrame';
import { sharpen } from './sharpen';
import type { FoundCode, FrameSize, Point } from './types';

/** Pause between two frames: the outlines follow the code while the page stays responsive. */
const PAUSE_MS = 60;

/** The second look enlarges the middle of the picture this much. */
const ZOOM = 2;

/** Reads the whole picture, and when that shows no code, its middle enlarged and sharpened: for small or blurred codes. */
async function findCodes(video: HTMLVideoElement, context: CanvasRenderingContext2D, { width, height }: FrameSize) {
  context.drawImage(video, 0, 0);
  const codes = await decodeFrame(context.getImageData(0, 0, width, height));
  if (codes.length > 0) return codes;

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
 * code; `onFailed` says that the decoder could not be loaded and ends the search.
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

    const look = async () => {
      const element = video.current;
      if (context && element && element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && element.videoWidth > 0) {
        const size = { width: element.videoWidth, height: element.videoHeight };
        if (canvas.width !== size.width || canvas.height !== size.height) Object.assign(canvas, size);
        try {
          const codes = await findCodes(element, context, size);
          if (!stopped) onFrame(codes, size);
        } catch {
          if (!stopped) onFailed();
          return;
        }
      }
      if (!stopped) timer = setTimeout(look, PAUSE_MS);
    };
    void look();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, video]);
}

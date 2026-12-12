import { Spinner } from '@heroui/react';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from '../../i18n';
import { Button } from '../button';
import { StatusAlert } from '../StatusAlert';
import { CameraSelect } from './CameraSelect';
import { CodeOutline } from './CodeOutline';
import de from './de.json';
import en from './en.json';
import type { FoundCode, FrameSize, JudgedCode } from './types';
import { useCamera } from './useCamera';
import { useQrDetection } from './useQrDetection';

/** How long the green outline shows before `onScan`, so the person sees which code was taken. */
const SUCCESS_MS = 600;
/** A code that drops out of single frames keeps its outline this long, instead of flickering. */
const KEEP_MS = 300;

export interface QrScannerProps {
  /** Gets the text of the first usable code, once. The scanner then stays frozen until it is unmounted. */
  onScan: (text: string) => void;
  /**
   * Says why a code cannot be used here, in a few words shown next to it; null when it can. Scanning goes on after an
   * unusable code. Without it every QR code is accepted.
   */
  findProblem?: (text: string) => string | null;
  /** What to do instead when there is no camera picture, such as "Type the code instead." */
  fallbackHint?: string;
}

const distanceToCenter = ({ corners }: FoundCode, { width, height }: FrameSize) =>
  Math.hypot((corners[0].x + corners[2].x - width) / 2, (corners[0].y + corners[2].y - height) / 2);

/**
 * The QR code scanner of Attraccess and its plugins: a live camera picture in which every code gets a green outline when
 * it fits, or a red one with the reason when it does not. Use `QrScannerModal` to show it in a dialog. Frames are
 * decoded in the browser and never leave it.
 */
export function QrScanner({ onScan, findProblem, fallbackHint }: Readonly<QrScannerProps>) {
  const { t } = useTranslations({ en, de });
  const video = useRef<HTMLVideoElement>(null);
  const lastSeen = useRef(0);
  const [frame, setFrame] = useState<FrameSize>({ width: 4, height: 3 });
  const [codes, setCodes] = useState<JudgedCode[]>([]);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [decoderFailed, setDecoderFailed] = useState(false);
  const camera = useCamera(!decoderFailed);

  const problem = decoderFailed ? 'decoder' : camera.problem;
  const playing = camera.stream !== null && problem === null;

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.srcObject = camera.stream;
    // Rejects when the picture goes away before it plays, which is no problem here.
    if (camera.stream) element.play().catch(() => undefined);
    setCodes([]);
  }, [camera.stream, problem]);

  useQrDetection(video, playing && accepted === null, {
    onFrame: (found, size) => {
      setFrame((shown) => (shown.width === size.width && shown.height === size.height ? shown : size));
      const judged = found.map((code) => ({ ...code, problem: findProblem?.(code.text) ?? null }));
      const [best] = judged
        .filter((code) => code.problem === null)
        .sort((a, b) => distanceToCenter(a, size) - distanceToCenter(b, size));
      if (best) {
        video.current?.pause();
        setCodes([best]);
        setAccepted(best.text);
        return;
      }
      const now = Date.now();
      if (judged.length > 0) lastSeen.current = now;
      if (judged.length > 0 || now - lastSeen.current > KEEP_MS) setCodes(judged);
    },
    onFailed: () => setDecoderFailed(true),
  });

  const latestOnScan = useRef(onScan);
  useEffect(() => {
    latestOnScan.current = onScan;
  });
  useEffect(() => {
    if (accepted === null) return;
    const timer = setTimeout(() => latestOnScan.current(accepted), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [accepted]);

  const reason = codes.find((code) => code.problem !== null)?.problem ?? '';
  const status = accepted === null ? reason : t('found');

  return (
    <div className="flex w-full flex-col gap-3" data-cy="qr-scanner">
      {problem ? (
        <>
          <StatusAlert status="warning" title={t(`problem.${problem}.title`)} data-cy="qr-scanner-problem">
            {[t(`problem.${problem}.text`), fallbackHint].filter(Boolean).join(' ')}
          </StatusAlert>
          {problem !== 'insecure' && (
            <Button
              variant="secondary"
              className="self-start"
              onPress={() => {
                setDecoderFailed(false);
                camera.retry();
              }}
              data-cy="qr-scanner-retry"
            >
              {t('retry')}
            </Button>
          )}
        </>
      ) : (
        <>
          {/* As large as fits without cropping, so the outlines can use the proportions of the picture. */}
          <div
            className="relative mx-auto overflow-hidden rounded-2xl bg-black"
            style={{
              aspectRatio: `${frame.width} / ${frame.height}`,
              width: `min(100%, ${((55 * frame.width) / frame.height).toFixed(2)}dvh)`,
            }}
          >
            <video
              ref={video}
              muted
              playsInline
              aria-label={t('preview')}
              className={`size-full ${camera.mirrored ? '-scale-x-100' : ''}`}
              data-cy="qr-scanner-video"
            />
            {!playing && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Spinner aria-label={t('starting')} />
              </div>
            )}
            {codes.map((code, index) => (
              // The same code may be in the picture twice.
              <CodeOutline key={`${code.text}-${index}`} code={code} frame={frame} mirrored={camera.mirrored} />
            ))}
          </div>
          <p className="text-center text-sm text-muted">{t('hint')}</p>
        </>
      )}
      <p role="status" className="sr-only">
        {problem ? t(`problem.${problem}.title`) : status}
      </p>
      <CameraSelect
        cameras={camera.cameras}
        selectedId={camera.cameraId}
        onSelect={camera.choose}
        isDisabled={accepted !== null || decoderFailed}
      />
    </div>
  );
}

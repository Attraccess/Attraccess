// The camera as a picture that is fetched again every few seconds, only while it is shown and the tab is visible.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cameraUrl } from '../api';
import { usePrinterTranslations } from '../i18n';

const REFRESH_MS = 3000;
/** For a camera that stays silent; one missed picture is asked for again at the normal pace. */
const RETRY_MS = 15_000;

export function CameraPicture({
  printerId,
  isPaused = false,
  children,
}: {
  printerId: number;
  /** While something covers it, no pictures are fetched. */
  isPaused?: boolean;
  /** Lies on the picture. */
  children?: ReactNode;
}) {
  const { t } = usePrinterTranslations();
  const [tick, setTick] = useState(0);
  // `loading`: nothing shown yet; a failed read hides the picture until one works again.
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');

  // The next picture is asked for after the last one arrived, so a slow camera is not flooded.
  const [answered, setAnswered] = useState(0);
  const failures = useRef(0);
  useEffect(() => {
    if (isPaused) return;
    const timer = setTimeout(
      () => {
        if (document.visibilityState === 'visible') setTick((value) => value + 1);
        else setAnswered((value) => value + 1);
      },
      failures.current > 1 ? RETRY_MS : REFRESH_MS,
    );
    return () => clearTimeout(timer);
  }, [answered, isPaused]);

  const done = (next: 'shown' | 'failed') => {
    setState(next);
    failures.current = next === 'failed' ? failures.current + 1 : 0;
    setAnswered((value) => value + 1);
  };

  return (
    <div className="pr:relative pr:flex pr:aspect-video pr:w-full pr:items-center pr:justify-center pr:overflow-hidden pr:rounded-lg pr:bg-surface-secondary">
      {state === 'failed' && <span className="pr:text-sm pr:text-muted">{t('card.noPicture')}</span>}
      <img
        src={cameraUrl(printerId, tick)}
        crossOrigin="use-credentials"
        alt={t('card.camera')}
        className={state === 'failed' ? 'pr:hidden' : 'pr:h-full pr:w-full pr:object-contain'}
        onLoad={() => done('shown')}
        onError={() => done('failed')}
        data-cy="printers-camera"
      />
      {children}
    </div>
  );
}

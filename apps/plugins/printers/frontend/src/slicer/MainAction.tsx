// What comes next with the plate: slice it, wait for the slice, or print it.
import { useEffect, useRef, type ReactNode } from 'react';
import { Spinner } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { PlayIcon, ScissorsIcon } from 'lucide-react';
import type { JobView } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { isQueued } from './useSliceJob';

export function MainAction({
  job,
  print,
  isAgain,
  mayRetry,
  isPending,
  isDisabled,
  isStale,
  onSlice,
  onCancel,
}: {
  job: JobView | null;
  /** Set while the result of what is shown is there; `why` says what keeps it from being printed now. */
  print: { why: string | null; more: ReactNode; onPress: () => void } | null;
  /** It was sliced before, whether or not that result still fits. */
  isAgain: boolean;
  /** The last slice failed, but the one before still is one of what is shown. */
  mayRetry: boolean;
  isPending: boolean;
  isDisabled: boolean;
  /** The file has to be loaded again first: its button goes away together with its note. */
  isStale: boolean;
  onSlice: () => void;
  onCancel: () => void;
}) {
  const { t } = usePrinterTranslations();
  const queued = isQueued(job);
  const box = useRef<HTMLDivElement>(null);
  /** Stays true when the focused button goes away: that takes the focus without a blur. */
  const focused = useRef(false);
  const wasStale = useRef(false);
  const state = queued ? 'queued' : print ? 'print' : 'slice';
  const focus = () => box.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  useEffect(() => {
    if (focused.current) focus();
  }, [state]);
  useEffect(() => {
    if (wasStale.current && !isStale && document.activeElement === document.body) focus();
    wasStale.current = isStale;
  }, [isStale]);

  const slice = (variant: 'primary' | 'secondary') => (
    <Button
      fullWidth
      variant={variant}
      onPress={onSlice}
      isPending={isPending}
      isDisabled={isDisabled}
      data-cy="printers-slice"
    >
      <ScissorsIcon className="pr:size-4 pr:shrink-0" /> {t(isAgain ? 'slicer.sliceAgain' : 'slicer.slice')}
    </Button>
  );

  return (
    <div
      ref={box}
      className="pr:flex pr:flex-col pr:gap-2"
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        // The browser window losing the focus is no blur: the button gets it back with the window.
        focused.current = !!box.current?.contains(document.activeElement);
      }}
    >
      {queued && (
        <div className="pr:flex pr:items-center pr:gap-3">
          <Spinner size="sm" />
          <span className="pr:flex-1" role="status">
            {t(`slicer.job.${job?.state}`)}
          </span>
          <Button variant="secondary" onPress={onCancel}>
            {t('common.cancel')}
          </Button>
        </div>
      )}
      {!queued && print && (
        <>
          <Button
            fullWidth
            variant="primary"
            onPress={print.onPress}
            isDisabled={print.why !== null}
            aria-describedby={print.why === null ? undefined : 'printers-slicer-why'}
            data-cy="printers-slicer-print-button"
          >
            <PlayIcon className="pr:size-4 pr:shrink-0" /> {t('slicer.print.print')}
          </Button>
          {print.why !== null && (
            <p id="printers-slicer-why" className="pr:text-sm pr:text-muted">
              {print.why}
            </p>
          )}
          {print.more}
          {mayRetry && slice('secondary')}
        </>
      )}
      {!queued && !print && slice('primary')}
    </div>
  );
}

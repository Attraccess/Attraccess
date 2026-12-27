// The bottom of the editor: what is wrong and the button that slices. Always in reach: it stays at the bottom of the
// screen while scrolling through the choices.
import { useEffect, useRef } from 'react';
import { Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ScissorsIcon } from 'lucide-react';
import type { JobView } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChangedElsewhere } from './ChangedElsewhere';
import { isQueued } from './useSliceJob';

export function SliceBar({
  job,
  isChanged,
  isUnsavable,
  onReload,
  problems,
  saveError,
  onSaveAgain,
  isAgain,
  hasResult,
  printerName,
  isPending,
  isDisabled,
  onSlice,
  onCancel,
  onHeight,
}: {
  job: JobView | null;
  /** The project was changed elsewhere. */
  isChanged: boolean;
  /** What is shown cannot be saved, however often it is tried. */
  isUnsavable: boolean;
  onReload: () => Promise<unknown>;
  problems: string[];
  /** Why the last change is not saved. */
  saveError: string | null;
  onSaveAgain: () => void;
  /** This printer was sliced for before, whether or not that result still fits. */
  isAgain: boolean;
  /** A result is shown already. */
  hasResult: boolean;
  printerName: string;
  isPending: boolean;
  isDisabled: boolean;
  onSlice: () => void;
  onCancel: () => void;
  /** How much of the screen's bottom the bar covers: it grows with what is wrong. */
  onHeight: (height: number) => void;
}) {
  const { t } = usePrinterTranslations();
  const queued = isQueued(job);
  const action = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = bar.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => onHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [onHeight]);
  /** Stays true when the focused button goes away: that takes the focus without a blur. */
  const focused = useRef(false);
  useEffect(() => {
    // Without scrolling: the end of a slice brings its result into view.
    if (focused.current) action.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [queued]);

  const isStale = isChanged || isUnsavable;
  /** The project was asked for again: the button for it goes away together with its notice. */
  const reloaded = useRef(false);
  const reload = () => {
    reloaded.current = true;
    return onReload();
  };
  useEffect(() => {
    if (isStale || !reloaded.current) return;
    reloaded.current = false;
    if (document.activeElement === document.body)
      action.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [isStale]);

  return (
    // Below the page's own padding, or the choices show through beneath the button.
    <div
      ref={bar}
      data-slice-bar
      className="pr:sticky pr:-bottom-4 pr:z-10 pr:flex pr:flex-col pr:gap-2 pr:bg-background pr:py-3 pr:md:-bottom-6 pr:lg:-bottom-8"
    >
      {isStale && <ChangedElsewhere isUnsavable={isUnsavable} onReload={reload} />}
      {problems.map((problem) => (
        <StatusAlert key={problem} role="alert" status="danger" title={problem} />
      ))}
      {saveError && !isUnsavable && (
        <StatusAlert role="alert" status="danger" title={t('slicer.prepare.notSaved')}>
          <span className="pr:flex pr:flex-col pr:items-start pr:gap-2">
            {saveError}
            <Button size="sm" variant="secondary" onPress={onSaveAgain}>
              {t('slicer.prepare.saveAgain')}
            </Button>
          </span>
        </StatusAlert>
      )}
      <div
        ref={action}
        onFocus={() => {
          focused.current = true;
        }}
        onBlur={() => {
          // The browser window losing the focus is no blur: the button gets it back with the window.
          focused.current = !!action.current?.contains(document.activeElement);
        }}
      >
        {queued ? (
          <div className="pr:flex pr:items-center pr:gap-3">
            <Spinner size="sm" />
            <span className="pr:flex-1" role="status">
              {t(`slicer.job.${job?.state}`)}
            </span>
            <Button variant="secondary" onPress={onCancel}>
              {t('common.cancel')}
            </Button>
          </div>
        ) : (
          <Button
            fullWidth
            // A long printer name takes a second line.
            className="pr:h-auto pr:min-h-10 pr:py-2 pr:whitespace-normal pr:wrap-anywhere"
            variant={hasResult ? 'secondary' : 'primary'}
            onPress={onSlice}
            isPending={isPending}
            isDisabled={isDisabled}
            data-cy="printers-slice"
          >
            <ScissorsIcon className="pr:size-4 pr:shrink-0" />{' '}
            {t(isAgain ? 'slicer.sliceAgainFor' : 'slicer.sliceFor', { name: printerName })}
          </Button>
        )}
      </div>
    </div>
  );
}

// The bottom of the editor: what is wrong and the button that slices. Always in reach: it stays at the bottom of the
// screen while scrolling through the choices.
import { useEffect, useRef, type ReactNode } from 'react';
import { Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { ScissorsIcon } from 'lucide-react';
import type { JobView } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { isQueued } from './useSliceJob';

export function SliceBar({
  job,
  notice,
  problems,
  saveError,
  onSaveAgain,
  isAgain,
  isPending,
  isDisabled,
  onSlice,
  onCancel,
}: {
  job: JobView | null;
  notice: ReactNode;
  problems: string[];
  /** Why the last change is not saved. */
  saveError: string | null;
  onSaveAgain: () => void;
  /** A result is shown already. */
  isAgain: boolean;
  isPending: boolean;
  isDisabled: boolean;
  onSlice: () => void;
  onCancel: () => void;
}) {
  const { t } = usePrinterTranslations();
  const queued = isQueued(job);
  const action = useRef<HTMLDivElement>(null);
  /** Stays true when the focused button goes away: that takes the focus without a blur. */
  const focused = useRef(false);
  useEffect(() => {
    // Without scrolling: the end of a slice brings its result into view.
    if (focused.current) action.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [queued]);

  return (
    // Below the page's own padding, or the choices show through beneath the button.
    <div className="pr:sticky pr:-bottom-4 pr:z-10 pr:flex pr:flex-col pr:gap-2 pr:bg-background pr:py-3 pr:md:-bottom-6 pr:lg:-bottom-8">
      {notice}
      {problems.map((problem) => (
        <StatusAlert key={problem} role="alert" status="danger" title={problem} />
      ))}
      {saveError && (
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
            variant={isAgain ? 'secondary' : 'primary'}
            onPress={onSlice}
            isPending={isPending}
            isDisabled={isDisabled}
            data-cy="printers-slice"
          >
            <ScissorsIcon className="pr:size-4" /> {t(isAgain ? 'slicer.sliceAgain' : 'slicer.slice')}
          </Button>
        )}
      </div>
    </div>
  );
}

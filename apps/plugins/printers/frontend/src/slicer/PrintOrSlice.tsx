// The way from the plate to the print: whether the slice is ready or was started, and the button for what comes next.
import { useNavigate } from 'react-router-dom';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { JobView, SlicerContext } from '../../../shared/slicer/types';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { MainAction } from './MainAction';
import { Note } from './Note';
import { printObstacle } from './printObstacle';

export function PrintOrSlice({
  context,
  view,
  job,
  current,
  hasResult,
  fileId,
  isStarted,
  isOwn,
  isPending,
  isDisabled,
  isStale,
  onPrint,
  onSlice,
  onCancel,
}: {
  context: SlicerContext;
  /** Null: the person may not see the printer; undefined: not known yet. */
  view: MachineView | null | undefined;
  job: JobView | null;
  /** The last slice, when it was made from what is shown. */
  current: JobView | null;
  hasResult: boolean;
  /** The kept file of the result; null when it is gone. */
  fileId: number | null;
  /** That file was started from here. */
  isStarted: boolean;
  /** False for a manager who looks at another person's file. */
  isOwn: boolean;
  isPending: boolean;
  isDisabled: boolean;
  isStale: boolean;
  onPrint: () => void;
  onSlice: () => void;
  onCancel: () => void;
}) {
  const { t } = usePrinterTranslations();
  const navigate = useNavigate();
  const { resourceId } = context;
  const obstacle = fileId === null ? 'gone' : printObstacle(resourceId, view);
  const toResource = resourceId !== null && (
    <Button size="sm" variant="secondary" onPress={() => navigate(`/resources/${resourceId}`)}>
      {t('slicer.print.toResource')}
    </Button>
  );
  const print = {
    why: obstacle && t(`slicer.check.cannotStart.${obstacle}`),
    // After a start its note has the way there already.
    more: obstacle === 'busy' && !isStarted ? toResource : null,
    onPress: onPrint,
  };
  return (
    <>
      {fileId !== null && !isStarted && (
        <Note status="success">
          {t(isOwn ? 'slicer.check.kept' : 'slicer.check.keptForOwner', { name: context.printerName })}
        </Note>
      )}
      {isStarted && (
        <Note status="info" role="status">
          {t('slicer.print.started')}
          {toResource}
        </Note>
      )}
      <MainAction
        job={job}
        print={hasResult ? print : null}
        isAgain={job?.state === 'done' || !!job?.previous}
        mayRetry={current?.state !== 'done' || fileId === null}
        isPending={isPending}
        // What is shown is not what would be sliced.
        isDisabled={isDisabled || isStale}
        isStale={isStale}
        onSlice={onSlice}
        onCancel={onCancel}
      />
    </>
  );
}

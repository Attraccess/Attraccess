// The way from the plate to the print: the button for what comes next, and what keeps the print from being started.
import { useNavigate } from 'react-router-dom';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { JobView, SlicerContext } from '../../../shared/slicer/types';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { MainAction } from './MainAction';
import { printObstacle } from './printObstacle';

/** What is seen and answered on the page of the resource. */
const AT_THE_RESOURCE = ['busy', 'filament', 'filamentHelp'];

export function PrintOrSlice({
  context,
  view,
  job,
  current,
  hasResult,
  fileId,
  isStarted,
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
  /** It was started from here, which its note says. */
  isStarted: boolean;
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
    more: obstacle !== null && AT_THE_RESOURCE.includes(obstacle) && !isStarted ? toResource : null,
    onPress: onPrint,
  };
  return (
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
  );
}

// Temperatures, pushing filament and moving the axes.
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { ExtrudeControls } from './ExtrudeControls';
import { FilamentProgress } from './FilamentProgress';
import { HeatControls } from './HeatControls';
import { MoveControls } from './MoveControls';
import { OperateDialog } from './OperateDialog';
import { useOperate } from './useOperate';

export function MachineDialog({
  view,
  onDone,
  onClose,
}: {
  view: MachineView;
  onDone: () => unknown;
  onClose: () => void;
}) {
  const { t } = usePrinterTranslations();
  const operate = useOperate(view.printerId, onDone);
  return (
    <OperateDialog
      title={t('card.machine')}
      view={view}
      operate={operate}
      onClose={onClose}
      dataCy="printers-machine-dialog"
    >
      <FilamentProgress view={view} />
      <HeatControls view={view} operate={operate} />
      <ExtrudeControls view={view} operate={operate} />
      <MoveControls view={view} operate={operate} />
    </OperateDialog>
  );
}

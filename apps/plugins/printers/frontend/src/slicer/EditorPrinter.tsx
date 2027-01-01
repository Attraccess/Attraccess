// The printer the file is prepared for, and what it does right now.
import type { SlicerContext } from '../../../shared/slicer/types';
import { workOf } from '../../../shared/machine/canHandle';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { PrinterBox } from './PrinterBox';

export function EditorPrinter({
  context,
  view,
  isUploading,
  isSwitching,
  isFocused,
  onChange,
}: {
  context: SlicerContext;
  /** Null: the person may not see it; undefined: not known yet. */
  view: MachineView | null | undefined;
  /** Another printer would not have the model that is on its way. */
  isUploading: boolean;
  isSwitching: boolean;
  /** The person just changed to this printer. */
  isFocused: boolean;
  onChange: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  const { mountedDiameter } = context;
  const state = view && t(view.online ? `state.${workOf(view) ?? view.state ?? 'unknown'}` : 'state.offline');
  const progress = view?.online && view.state === 'printing' ? view.progress : null;
  const detail = [
    state,
    progress !== null && `${Math.round(progress)} %`,
    mountedDiameter !== null && t('dialog.nozzle', { size: mountedDiameter.toLocaleString(language) }),
  ];
  return (
    <PrinterBox
      name={context.printerName}
      detail={detail.filter(Boolean).join(' · ')}
      onChange={onChange}
      isDisabled={isUploading}
      isPending={isSwitching}
      isFocused={isFocused}
    />
  );
}

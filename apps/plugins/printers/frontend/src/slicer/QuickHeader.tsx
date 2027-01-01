import { Button } from '@attraccess/plugins-frontend-ui';
import { PrinterIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';
import { SaveStatus, type SaveState } from './SaveStatus';

/** What stands on the canvas of a phone instead of in the header. */
export function QuickHeader({
  saveState,
  printerName,
  isDisabled,
  onPrinter,
}: {
  saveState: SaveState;
  printerName: string;
  isDisabled: boolean;
  /** Asks for another printer. */
  onPrinter: () => void;
}) {
  const { t } = usePrinterTranslations();
  return (
    <div className="pr:flex pr:min-w-0 pr:items-center pr:gap-2">
      <SaveStatus state={saveState} isIconOnly />
      <Button
        size="sm"
        variant="secondary"
        // The button puts its content into an element of its own, which must shrink too for a long name to be cut.
        className="pr:min-w-0 pr:*:min-w-0"
        aria-label={`${t('slicer.printer.label')}: ${printerName}, ${t('slicer.printer.change')}`}
        isDisabled={isDisabled}
        onPress={onPrinter}
      >
        <PrinterIcon aria-hidden className="pr:size-4 pr:shrink-0" />
        <span className="pr:truncate">{printerName}</span>
      </Button>
    </div>
  );
}

// Which printer the editor shows the file on, and changing it.
import { useId } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { PrinterIcon } from 'lucide-react';
import { usePrinterTranslations } from '../i18n';

export function PrinterBox({
  name,
  detail,
  onChange,
  isDisabled,
  isPending,
  isFocused,
}: {
  name: string;
  /** Its state and nozzle. */
  detail: string;
  onChange: () => void;
  isDisabled: boolean;
  /** Another printer was chosen: the file is saved before it is shown there. */
  isPending: boolean;
  /** It was just changed to: the dialog that had the focus is gone, and this says which printer it is now. */
  isFocused: boolean;
}) {
  const { t } = usePrinterTranslations();
  const printer = useId();
  return (
    <div className="pr:flex pr:items-center pr:gap-3">
      <PrinterIcon aria-hidden className="pr:size-5 pr:shrink-0 pr:text-muted" />
      <span id={printer} className="pr:flex pr:min-w-0 pr:flex-1 pr:flex-col">
        <span className="pr:sr-only">{t('slicer.printer.label')}</span>
        <span className="pr:font-medium pr:wrap-anywhere">{name}</span>
        <span className="pr:text-xs pr:text-muted">{detail}</span>
      </span>
      <Button
        size="sm"
        variant="secondary"
        onPress={onChange}
        isDisabled={isDisabled}
        isPending={isPending}
        autoFocus={isFocused}
        aria-describedby={printer}
        data-cy="printers-slicer-change"
      >
        {t('slicer.printer.change')}
      </Button>
    </div>
  );
}

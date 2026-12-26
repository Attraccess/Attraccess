// What the editor says about the printer a file is shown on.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../i18n';

export function ProjectNotes({
  printerName,
  isNewHere,
  isOutdated,
  ignored,
}: {
  printerName: string;
  /** The file never stood on this printer. */
  isNewHere: boolean;
  /** The last slice for this printer no longer fits the file. */
  isOutdated: boolean;
  /** Settings of the file this printer cannot use. */
  ignored: string[];
}) {
  const { t } = usePrinterTranslations();
  return (
    <>
      {isNewHere && <StatusAlert status="accent" title={t('slicer.printer.newHere')} />}
      {isOutdated && <StatusAlert status="warning" title={t('slicer.printer.sliceAgain', { name: printerName })} />}
      {ignored.length > 0 && (
        <StatusAlert
          status="warning"
          title={t('slicer.printer.ignored', { names: ignored.map((key) => t(`slicer.option.${key}`)).join(', ') })}
        />
      )}
    </>
  );
}

// What the editor says about the printer a file is shown on.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { OutdatedReason } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';

export function ProjectNotes({
  printerName,
  isNewHere,
  outdated,
  ignored,
  withheld,
}: {
  printerName: string;
  /** The file never stood on this printer. */
  isNewHere: boolean;
  /** Why the last slice for this printer no longer fits; null while it does. */
  outdated: OutdatedReason | null;
  /** Settings of the file this printer cannot use. */
  ignored: string[];
  /** Settings of the file the person may not use on this printer. */
  withheld: string[];
}) {
  const { t } = usePrinterTranslations();
  const names = (keys: string[]) => keys.map((key) => t(`slicer.option.${key}`)).join(', ');
  return (
    <>
      {isNewHere && <StatusAlert status="accent" title={t('slicer.printer.newHere')} />}
      {outdated && (
        <StatusAlert
          status="warning"
          title={t(outdated === 'printer' ? 'slicer.printer.settingsChanged' : 'slicer.printer.sliceAgain', {
            name: printerName,
          })}
        />
      )}
      {ignored.length > 0 && (
        <StatusAlert status="warning" title={t('slicer.printer.ignored', { names: names(ignored) })} />
      )}
      {withheld.length > 0 && (
        <StatusAlert status="warning" title={t('slicer.printer.withheld', { names: names(withheld) })} />
      )}
    </>
  );
}

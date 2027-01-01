import type { Plate } from '../api';
import { usePrinterTranslations } from '../i18n';

/** What the file was sliced for, as far as it is known. */
export function SlicedFor({ plate: { nozzle, plateType } }: { plate: Plate }) {
  const { t, language } = usePrinterTranslations();
  const parts = [
    plateType && t(`slicer.value.${plateType}`),
    nozzle !== null && t('dialog.nozzle', { size: nozzle.toLocaleString(language) }),
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="pr:text-sm pr:text-muted">{t('dialog.slicedFor', { what: parts.join(' · ') })}</p>;
}

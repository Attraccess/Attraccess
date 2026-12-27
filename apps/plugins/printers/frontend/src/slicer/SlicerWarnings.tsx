// What keeps the printer a file is shown on from slicing it.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';

export function SlicerWarnings({ context }: { context: SlicerContext }) {
  const { t } = usePrinterTranslations();
  return (
    <>
      {!context.available && <StatusAlert status="warning" title={t('slicer.unavailable')} />}
      {context.profileMissing && <StatusAlert status="warning" title={t('slicer.profileMissing')} />}
    </>
  );
}

// Why the slicer page offers less than usual.
import { Link } from 'react-router-dom';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { SlicerOverview } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';

export function LibraryNotices({
  overview,
  error,
}: {
  overview: SlicerOverview | undefined;
  /** Why the page could not be read. */
  error: unknown;
}) {
  const { t, language } = usePrinterTranslations();
  if (!overview) return error ? <StatusAlert status="danger" title={errorText(error, language)} /> : null;
  const slices = overview.printers.some((printer) => printer.slices);
  return (
    <>
      {!overview.available && overview.offered && <StatusAlert status="warning" title={t('slicer.unavailable')} />}
      {!slices && (
        <StatusAlert status="warning" title={t(overview.manager ? 'slicer.setUp' : 'slicer.noPrinter')}>
          {overview.manager && (
            <Link className="pr:underline" to="/devices">
              {t('slicer.openDevices')}
            </Link>
          )}
        </StatusAlert>
      )}
    </>
  );
}

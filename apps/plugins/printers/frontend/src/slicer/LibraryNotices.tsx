// Why the slicer page offers less than usual.
import { Link } from 'react-router-dom';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { SlicerOverview } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';

/** Where the host shows the settings of the plugins, the slicer connection among them. */
const SETTINGS_PATH = '/settings#plugins';

export function LibraryNotices({ overview }: { overview: SlicerOverview }) {
  const { t } = usePrinterTranslations();
  if (!overview.configured)
    return (
      <StatusAlert status="warning" title={t('slicer.notConfigured')}>
        {overview.manager && (
          <Link className="pr:underline" to={SETTINGS_PATH}>
            {t('slicer.openSettings')}
          </Link>
        )}
      </StatusAlert>
    );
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

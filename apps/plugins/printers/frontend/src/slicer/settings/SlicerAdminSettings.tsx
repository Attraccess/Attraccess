// System settings of the slicer: the connection and its state, the limits and the imported profiles.
import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../../i18n';
import { errorText } from '../../shared/errorText';
import { RefreshNotice } from '../../shared/RefreshNotice';
import { fetchSlicerSettings } from '../slicerApi';
import { ProfileImport } from './ProfileImport';
import { SETTINGS_KEY, SlicerConnectionForm } from './SlicerConnectionForm';

export function SlicerAdminSettings() {
  const { t, language } = usePrinterTranslations();
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: fetchSlicerSettings });
  return (
    <div className="pr:flex pr:flex-col pr:gap-4" data-cy="printers-slicer-settings">
      <h3 className="pr:text-base pr:font-semibold">{t('slicer.admin.title')}</h3>
      {settings.isError && !settings.data && (
        <StatusAlert role="alert" status="danger" title={errorText(settings.error, language)} />
      )}
      {settings.isLoading && <Spinner />}
      {settings.data && (
        <>
          <RefreshNotice error={settings.error} />
          <SlicerConnectionForm settings={settings.data} />
        </>
      )}
      {settings.data?.tokenConfigured && <ProfileImport />}
    </div>
  );
}

// Printer settings, section "Slicing". Shown once a slicer is set up, to people who may manage printers.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../../i18n';
import { errorText } from '../../shared/errorText';
import { fetchImportedProfiles, fetchMachineProfiles, fetchSlicerStatus, fetchSlicing } from '../slicerApi';
import { PROFILES_KEY } from './ProfileImport';
import { STATUS_KEY } from './SlicerConnectionForm';
import { SlicingForm } from './SlicingForm';

export function SlicingSettings({ printerId }: { printerId: number }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: fetchSlicerStatus, retry: false });
  const configured = !!status.data && status.data.state !== 'not_configured';
  const key = ['printers', 'slicing', printerId];
  const view = useQuery({ queryKey: key, queryFn: () => fetchSlicing(printerId), enabled: configured });
  const machines = useQuery({
    queryKey: ['printers', 'slicer-machines'],
    queryFn: fetchMachineProfiles,
    enabled: configured,
    retry: false,
  });
  const imported = useQuery({ queryKey: PROFILES_KEY, queryFn: fetchImportedProfiles, enabled: configured });
  // Not known because the check failed is no reason to hide the settings without a word.
  if (status.data ? !configured : !status.isFetched) return null;

  // Asking again after a first failure is neither an error nor an answer, and must not take the button away.
  const failed = [status, machines].filter((query) => query.isError || (query.isFetched && !query.data));
  const failure = view.error ?? machines.error ?? imported.error;
  return (
    <div className="pr:flex pr:flex-col pr:gap-4" data-cy="printers-slicing">
      <h3 className="pr:text-base pr:font-semibold">{t('slicer.setup.title')}</h3>
      {status.isError && (
        <StatusAlert role="alert" status="danger" title={t('slicer.admin.checkFailed')}>
          {errorText(status.error, language)}
        </StatusAlert>
      )}
      {failure && <StatusAlert role="alert" status="danger" title={errorText(failure, language)} />}
      {failed.length > 0 && (
        <div className="pr:flex pr:justify-end">
          <Button
            variant="secondary"
            onPress={() => failed.forEach((query) => void query.refetch())}
            isPending={failed.some((query) => query.isFetching)}
          >
            {t('slicer.setup.retry')}
          </Button>
        </div>
      )}
      {view.data && ((machines.data && imported.data) || failure) ? (
        <SlicingForm
          // The lists arriving later start the form afresh, from what is stored.
          key={`${printerId}-${machines.data ? 'lists' : 'none'}`}
          printerId={printerId}
          view={view.data}
          machines={machines.data ?? []}
          imported={imported.data ?? []}
          listsMissing={!machines.data || !imported.data}
          // A save answers without the suggestion, which the form still starts from when it is opened again.
          onSaved={(saved) => client.setQueryData<typeof saved>(key, (old) => ({ ...old, ...saved }))}
        />
      ) : (
        configured && !failure && <Spinner />
      )}
    </div>
  );
}

// Asks before an active maintenance is marked as done
// FEATURE: maintenance-management
import { AlertStatusIcon, StatusDialog, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Alert, AlertContent, AlertDescription, useOverlayState } from '@heroui/react';
import { ApiError, useFinishMaintenance, useFindMaintenancesKey } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { useToastMessage } from '../../../../../components/toastProvider';
import de from '../de.json';
import en from '../en.json';

interface Props {
  resourceId: number;
  maintenanceId: number;
  children: (onOpen: () => void) => ReactNode;
}

/** Somebody else finished (400) or deleted (404) the maintenance while the dialog was open. */
const isGone = (error: unknown) => error instanceof ApiError && (error.status === 400 || error.status === 404);

export function MarkDoneModal({ resourceId, maintenanceId, children }: Readonly<Props>) {
  const { isOpen, open, close } = useOverlayState();
  const queryClient = useQueryClient();
  const { t } = useTranslations({ de, en });
  const toast = useToastMessage();

  const finished = () => {
    queryClient.invalidateQueries({ queryKey: [useFindMaintenancesKey] });
    close();
  };

  const { mutate, isPending, error, reset } = useFinishMaintenance(undefined, {
    onSuccess: finished,
    onError: (failure) => {
      if (!isGone(failure)) return;
      // The refreshed page has no place for this dialog any more, so a toast says why it closed.
      finished();
      toast.info({
        title: t('actions.markDone.alreadyFinished.title'),
        description: t('actions.markDone.alreadyFinished.description'),
      });
    },
  });

  const onOpen = () => {
    reset();
    open();
  };

  return (
    <>
      {children(onOpen)}
      <StatusDialog
        isOpen={isOpen}
        onClose={close}
        status="info"
        title={t('actions.markDone.modal.title')}
        closeLabel={t('actions.markDone.modal.cancel')}
        action={{
          label: t('actions.markDone.modal.confirm'),
          onPress: () => mutate({ path: { resourceId, maintenanceId } }),
          isPending,
        }}
        data-cy="mark-maintenance-done-dialog"
      >
        <p>{t('actions.markDone.modal.message')}</p>
        {error && !isGone(error) ? (
          <Alert status="danger" className="mt-4">
            <AlertStatusIcon status="danger" />
            <AlertContent>
              <AlertDescription>
                {t(error instanceof ApiError ? 'actions.markDone.error.failed' : 'actions.markDone.error.offline')}
              </AlertDescription>
            </AlertContent>
          </Alert>
        ) : null}
      </StatusDialog>
    </>
  );
}

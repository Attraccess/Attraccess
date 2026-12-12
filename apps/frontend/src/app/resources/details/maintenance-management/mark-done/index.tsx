// Asks before an active maintenance is marked as done
// FEATURE: maintenance-management
import { AlertStatusIcon, StatusDialog, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Alert, AlertContent, AlertDescription, useOverlayState } from '@heroui/react';
import { useFinishMaintenance, useFindMaintenancesKey } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { ReactNode } from 'react';
import de from '../de.json';
import en from '../en.json';

interface Props {
  resourceId: number;
  maintenanceId: number;
  children: (onOpen: () => void) => ReactNode;
}

export function MarkDoneModal({ resourceId, maintenanceId, children }: Readonly<Props>) {
  const { isOpen, open, close } = useOverlayState();
  const queryClient = useQueryClient();
  const { t } = useTranslations({ de, en });

  const { mutate, isPending, error, reset } = useFinishMaintenance(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [useFindMaintenancesKey] });
      close();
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
        {error ? (
          <Alert status="danger">
            <AlertStatusIcon status="danger" />
            <AlertContent>
              <AlertDescription>{(error as Error).message}</AlertDescription>
            </AlertContent>
          </Alert>
        ) : null}
      </StatusDialog>
    </>
  );
}

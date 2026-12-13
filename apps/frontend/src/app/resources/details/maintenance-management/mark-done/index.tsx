// Asks before an active maintenance is marked as done
// FEATURE: maintenance-management
import { ConfirmableButton, useTranslations } from '@attraccess/plugins-frontend-ui';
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
  const queryClient = useQueryClient();
  const { t } = useTranslations({ de, en });
  const toast = useToastMessage();
  const { mutateAsync: finish } = useFinishMaintenance();

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [useFindMaintenancesKey] });
  };

  const onConfirm = async () => {
    try {
      await finish({ path: { resourceId, maintenanceId } });
    } catch (error) {
      if (toast.licenseRefusal(error)) throw error;
      if (!isGone(error)) {
        toast.error({
          title: t('actions.markDone.error.title'),
          description: t(
            error instanceof ApiError ? 'actions.markDone.error.failed' : 'actions.markDone.error.offline',
          ),
        });
        throw error;
      }
      // Nothing is left to confirm: the dialog closes, and the toast says why.
      toast.info({
        title: t('actions.markDone.alreadyFinished.title'),
        description: t('actions.markDone.alreadyFinished.description'),
      });
    }
    refresh();
  };

  return (
    <ConfirmableButton
      label={t('actions.markDone.modal.confirm')}
      status="info"
      onConfirm={onConfirm}
      confirm={{
        title: t('actions.markDone.modal.title'),
        message: t('actions.markDone.modal.message'),
        cancelLabel: t('actions.markDone.modal.cancel'),
        'data-cy': 'mark-maintenance-done-dialog',
      }}
      renderActivator={(open) => children(open)}
    />
  );
}

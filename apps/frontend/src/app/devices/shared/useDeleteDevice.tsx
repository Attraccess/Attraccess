import { useDevicesDeleteOne, type ApiError } from '@attraccess/react-query-client';
import { FlowsUsingDevice, type ConfirmableConfirmOptions } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../components/toastProvider';
import { getApiErrorMessage } from '../../../utils/apiError';
import { useRefreshDevices } from './useRefreshDevices';
import { useSharedTranslations } from './useSharedTranslations';

interface DeviceToDelete {
  provider: string;
  id: string;
  name: string;
}

/** Deletes a device of any provider that allows it, and asks for it with the flows that use it. */
export function useDeleteDevice() {
  const { t } = useSharedTranslations();
  const toast = useToastMessage();
  const refresh = useRefreshDevices();
  const { mutateAsync } = useDevicesDeleteOne(undefined, {
    onSuccess: () => {
      toast.success({ title: t('delete.success') });
      void refresh();
    },
    onError: (error) => {
      const reason = getApiErrorMessage(error as ApiError | Error);
      // Some providers want more to delete a device than to change it, and "Delete" is offered nevertheless.
      const description = reason === 'Insufficient permissions' ? t('delete.forbidden') : reason;
      toast.error({ title: t('delete.error'), description });
    },
  });

  const confirmFor = ({ provider, id, name }: DeviceToDelete): ConfirmableConfirmOptions => ({
    title: t('delete.title', { name }),
    message: (
      <div className="flex flex-col gap-3">
        <p>{t('delete.message')}</p>
        <FlowsUsingDevice provider={provider} deviceId={id} />
      </div>
    ),
    confirmLabel: t('delete.confirm'),
    'data-cy': 'device-delete-dialog',
    confirmDataCy: 'device-delete-confirm',
  });

  return {
    remove: ({ provider, id }: DeviceToDelete) => mutateAsync({ path: { provider, deviceId: id } }),
    confirmFor,
  };
}

import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import { useCustomDevicesDeleteOne, type ApiError } from '@attraccess/react-query-client';
import type { ConfirmableConfirmOptions } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../components/toastProvider';
import { getApiErrorMessage } from '../../../utils/apiError';
import { FlowsUsingDevice } from './FlowsUsingDevice';
import { useRefreshDevices } from './useRefreshDevices';
import { useSharedTranslations } from './useSharedTranslations';

/** Deletes a self-defined device, and asks for it with the flows that use it. */
export function useDeleteDevice() {
  const { t } = useSharedTranslations();
  const toast = useToastMessage();
  const refresh = useRefreshDevices();
  const { mutateAsync } = useCustomDevicesDeleteOne(undefined, {
    onSuccess: () => {
      toast.success({ title: t('delete.success') });
      void refresh();
    },
    onError: (error) =>
      toast.error({ title: t('delete.error'), description: getApiErrorMessage(error as ApiError | Error) }),
  });

  const confirmFor = ({ id, name }: { id: string; name: string }): ConfirmableConfirmOptions => ({
    title: t('delete.title', { name }),
    message: (
      <div className="flex flex-col gap-3">
        <p>{t('delete.message')}</p>
        <FlowsUsingDevice provider={CUSTOM_DEVICE_PROVIDER} deviceId={id} />
      </div>
    ),
    confirmLabel: t('delete.confirm'),
    'data-cy': 'device-delete-dialog',
    confirmDataCy: 'device-delete-confirm',
  });

  return { remove: (id: string) => mutateAsync({ path: { id } }), confirmFor };
}

import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import {
  type PluginDataSummaryDto,
  type PluginRemovalResultDto,
  useDeleteRemovedPluginData,
  UseGetRemovedPluginDataKeyFn,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useToastMessage } from '../../../../../components/toastProvider';
import { installFailureReason } from '../marketplace/describeInstallFailure';
import { ProtectedDataConfirmation } from '../pluginData/ProtectedDataConfirmation';
import { isProtectedDataConfirmed } from '../pluginData/isProtectedDataConfirmed';
import { usePluginDataSummaryText } from '../pluginData/usePluginDataSummaryText';
import { usePluginsTranslations } from '../usePluginsTranslations';

interface Props {
  /** The data to delete; the dialog is open while this is set. */
  data: PluginDataSummaryDto | null;
  onClose: () => void;
}

/**
 * Confirms deleting the data of a removed plugin (error variant). Protected data also needs the plugin name typed;
 * the server checks it again.
 */
export function DeleteRemovedPluginDataDialog({ data, onClose }: Readonly<Props>) {
  const { t } = usePluginsTranslations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const describeData = usePluginDataSummaryText();
  const [confirmation, setConfirmation] = useState('');
  const { mutateAsync, isPending } = useDeleteRemovedPluginData();

  const close = () => {
    setConfirmation('');
    onClose();
  };

  // A leftover without a recorded name is named by its plugin id, in sentences of its own.
  const title = data
    ? data.pluginName
      ? t('removedData.confirmTitle', { pluginName: data.pluginName })
      : t('removedData.confirmTitleUnknown', { pluginId: data.pluginId })
    : '';
  const confirmed = data ? isProtectedDataConfirmed([data], { [data.pluginName ?? '']: confirmation }) : false;

  const remove = async () => {
    if (!data) return;
    try {
      const result = (await mutateAsync({
        path: { pluginId: data.pluginId },
        body: data.protected ? { confirmation } : {},
      })) as PluginRemovalResultDto | undefined;
      if (result?.dataDeletionIncomplete?.length) {
        toast.warning({
          title: t('deleteConfirmation.dataIncomplete'),
          description: data.pluginName
            ? t('deleteConfirmation.dataIncompleteDescription', { plugins: data.pluginName })
            : t('removedData.incompleteUnknown', { pluginId: data.pluginId }),
        });
      } else {
        toast.success({ title: t('removedData.success') });
      }
      close();
    } catch (error) {
      toast.error({ title: t('removedData.error'), description: installFailureReason(error) ?? undefined });
    } finally {
      await queryClient.invalidateQueries({ queryKey: UseGetRemovedPluginDataKeyFn() });
    }
  };

  return (
    <StatusDialog
      isOpen={data !== null}
      onClose={close}
      status="error"
      title={title}
      action={{
        label: t('removedData.delete'),
        onPress: () => void remove(),
        isPending,
        isDisabled: !confirmed,
        'data-cy': 'removed-plugin-data-delete-confirm',
      }}
      data-cy="removed-plugin-data-delete-dialog"
    >
      {data ? (
        <div className="flex flex-col gap-3">
          <p>{t('removedData.confirmMessage', { summary: describeData(data) })}</p>
          {data.protected ? (
            <ProtectedDataConfirmation data={data} value={confirmation} onChange={setConfirmation} />
          ) : null}
        </div>
      ) : null}
    </StatusDialog>
  );
}

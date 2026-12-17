import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { ConfirmableButton, FlowsUsingDevice } from '@attraccess/plugins-frontend-ui';
import { useRef, useState } from 'react';
import type { WagoController } from '../api/client';
import { useRemoveControllerMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { useRuntimeStatus } from '../runtime/useRuntimeStatus';
import { RemovalDialogMessage, type RemovalDialogMessageHandle } from './RemovalDialogMessage';
import { RemoveControllerMessage } from './RemoveControllerMessage';

interface ControllerRemoveActionsProps {
  controller: WagoController;
  /** Called after the controller is removed. */
  onRemoved: () => void;
}

/** Remove (with the cleanup of the CC100) and, where that cannot work, Force delete. */
export function ControllerRemoveActions({ controller, onRemoved }: ControllerRemoveActionsProps) {
  const { t } = useWagoTranslations();
  const name = controller.name ?? controller.hardwareId;
  const claimed = controller.trustState === 'claimed';
  // Without managed SSH access (the same lookup the cleanup uses) removing cannot clean up the device.
  const runtimeStatus = useRuntimeStatus(claimed ? { controller } : null).data;
  const unmanaged = claimed && runtimeStatus?.management === 'reenrol_required';
  const removeMutation = useRemoveControllerMutation();
  const removeMessage = useRef<RemovalDialogMessageHandle>(null);
  const forceMessage = useRef<RemovalDialogMessageHandle>(null);
  // A failed removal also offers force delete, unless the server refused the user.
  const [lastFailure, setLastFailure] = useState<'failed' | 'refused' | null>(null);
  const forceAvailable = claimed && lastFailure !== 'refused' && (unmanaged || lastFailure === 'failed');
  const remove = async (force: boolean) => {
    const dialog = force ? forceMessage : removeMessage;
    dialog.current?.showError(null);
    try {
      await removeMutation.mutateAsync({ id: controller.id, force });
      onRemoved();
    } catch (error) {
      dialog.current?.showError(error instanceof Error ? error.message : t('remove.error'));
      const refused = error instanceof PluginApiError && [401, 403].includes(error.status);
      // Hiding force delete while its own dialog is open would unmount the dialog and its error.
      if (!force) setLastFailure(refused ? 'refused' : 'failed');
      throw error;
    }
  };
  return (
    <>
      <ConfirmableButton
        label={t('common.remove')}
        status="error"
        onConfirm={() => remove(false)}
        confirm={{
          title: t('remove.title'),
          message: (
            <RemovalDialogMessage ref={removeMessage}>
              <RemoveControllerMessage
                controllerId={controller.id}
                name={name}
                claimed={claimed}
                unmanaged={unmanaged}
              />
            </RemovalDialogMessage>
          ),
          confirmLabel: t('remove.title'),
          cancelLabel: t('remove.keep'),
        }}
      />
      {forceAvailable && (
        <ConfirmableButton
          label={t('remove.force')}
          status="error"
          onConfirm={() => remove(true)}
          confirm={{
            title: t('remove.forceTitle'),
            message: (
              <RemovalDialogMessage ref={forceMessage}>
                <p>{t('remove.forceDescription', { name })}</p>
                <FlowsUsingDevice provider="wago" deviceId={String(controller.id)} />
              </RemovalDialogMessage>
            ),
            confirmLabel: t('remove.force'),
            cancelLabel: t('remove.keep'),
          }}
        />
      )}
    </>
  );
}

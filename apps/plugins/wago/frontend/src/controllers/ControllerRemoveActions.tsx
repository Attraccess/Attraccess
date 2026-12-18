import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { ConfirmableButton, FlowsUsingDevice } from '@attraccess/plugins-frontend-ui';
import { useRef, useState } from 'react';
import type { WagoController } from '../api/client';
import { useRemoveControllerMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { useRuntimeStatus } from '../runtime/useRuntimeStatus';
import { RemovalDialogMessage, type RemovalDialogMessageHandle } from './RemovalDialogMessage';
import { ManualRevocationConfirmation } from './ManualRevocationConfirmation';
import { RemoveControllerMessage } from './RemoveControllerMessage';
import { useManualRevocationRemoval } from './useManualRevocationRemoval';

const isRefusal = (error: unknown) => error instanceof PluginApiError && [401, 403].includes(error.status);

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
  const manual = useManualRevocationRemoval(controller.id);
  const removeMessage = useRef<RemovalDialogMessageHandle>(null);
  const forceMessage = useRef<RemovalDialogMessageHandle>(null);
  // A failed removal also offers force delete, unless the server refused the user.
  const [lastFailure, setLastFailure] = useState<'failed' | 'refused' | null>(null);
  const forceAvailable = claimed && lastFailure !== 'refused' && (unmanaged || lastFailure === 'failed');
  const remove = async (force: boolean) => {
    const dialog = force ? forceMessage : removeMessage;
    dialog.current?.showError(null);
    if (manual.required && !manual.isRevoked(force)) {
      dialog.current?.showError(t('remove.manualRequired'));
      throw new Error(t('remove.manualRequired'));
    }
    try {
      await manual.submit(controller.id, force, (id, forced) => removeMutation.mutateAsync({ id, force: forced }));
      onRemoved();
    } catch (error) {
      manual.refetchAfter(error);
      dialog.current?.showError(error instanceof Error ? error.message : t('remove.error'));
      // Hiding force delete while its own dialog is open would unmount the dialog and its error.
      if (!force) setLastFailure(isRefusal(error) ? 'refused' : 'failed');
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
              <ManualRevocationConfirmation
                controllerId={controller.id}
                checked={manual.isRevoked(false)}
                onCheckedChange={(value) => {
                  manual.setRevoked(false, value);
                  if (value) removeMessage.current?.showError(null);
                }}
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
                <ManualRevocationConfirmation
                  controllerId={controller.id}
                  checked={manual.isRevoked(true)}
                  onCheckedChange={(value) => {
                    manual.setRevoked(true, value);
                    if (value) forceMessage.current?.showError(null);
                  }}
                />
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

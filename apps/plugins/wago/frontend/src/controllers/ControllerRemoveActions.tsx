import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { ConfirmableButton, FlowsUsingDevice } from '@attraccess/plugins-frontend-ui';
import { useRef, useState } from 'react';
import { REMOVAL_BUSY, type LeftoverLogin } from '../../../shared/management';
import type { WagoController } from '../api/client';
import { useRemoveControllerMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { RemovalDialogMessage, type RemovalDialogMessageHandle } from './RemovalDialogMessage';
import { RemoveControllerMessage } from './RemoveControllerMessage';

/** The user may not remove, or only has to wait: force delete would not help with either. */
const isRefusal = (error: unknown) =>
  error instanceof PluginApiError &&
  ([401, 403].includes(error.status) || Object.values<string>(REMOVAL_BUSY).includes(error.message));

interface ControllerRemoveActionsProps {
  controller: WagoController;
  isDisabled: boolean;
  /** Called after the controller is removed, with the MQTT logins that could not be deleted. */
  onRemoved: (leftoverLogins: LeftoverLogin[]) => void;
}

/** Remove (with the cleanup of the CC100) and, after that failed, Force delete. */
export function ControllerRemoveActions({ controller, isDisabled, onRemoved }: ControllerRemoveActionsProps) {
  const { t } = useWagoTranslations();
  const name = controller.name ?? controller.hardwareId;
  const claimed = controller.trustState === 'claimed';
  const removeMutation = useRemoveControllerMutation();
  const removeMessage = useRef<RemovalDialogMessageHandle>(null);
  const forceMessage = useRef<RemovalDialogMessageHandle>(null);
  // A failed removal also offers force delete, unless the server refused the user.
  const [failed, setFailed] = useState(false);
  const remove = async (force: boolean) => {
    const dialog = force ? forceMessage : removeMessage;
    dialog.current?.showError(null);
    try {
      const result = await removeMutation.mutateAsync({ id: controller.id, force });
      onRemoved(result?.leftoverLogins ?? []);
    } catch (error) {
      dialog.current?.showError(error instanceof Error ? error.message : t('remove.error'));
      // Hiding force delete while its own dialog is open would unmount the dialog and its error.
      if (!force) setFailed(!isRefusal(error));
      throw error;
    }
  };
  return (
    <>
      <ConfirmableButton
        label={t('common.remove')}
        isDisabled={isDisabled}
        status="error"
        onConfirm={() => remove(false)}
        confirm={{
          title: t('remove.title'),
          message: (
            <RemovalDialogMessage ref={removeMessage}>
              <RemoveControllerMessage controllerId={controller.id} name={name} claimed={claimed} />
            </RemovalDialogMessage>
          ),
          confirmLabel: t('remove.title'),
          cancelLabel: t('remove.keep'),
        }}
      />
      {claimed && failed && (
        <ConfirmableButton
          label={t('remove.force')}
          isDisabled={isDisabled}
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

import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import {
  ConfirmableButton,
  FlowsUsingDevice,
  StandardDrawer,
  StatusAlert,
  useDateTimeFormatter,
} from '@attraccess/plugins-frontend-ui';
import { Button, Drawer } from '@heroui/react';
import { useRef, useState } from 'react';
import type { CommissioningSession } from '../api/client';
import { useRemoveControllerMutation } from '../api/queries';
import { ControllerDropCountsRow, ControllerDropCountsWarning } from '../diagnostics/DropCounts';
import { useWagoTranslations } from '../i18n';
import { NetworkChangeDetails } from '../runtime/NetworkChangeDetails';
import { RuntimeUpdateDetails } from '../runtime/RuntimeUpdateDetails';
import { useRuntimeStatus } from '../runtime/useRuntimeStatus';
import { CommissioningStatus } from './CommissioningStatus';
import { RemovalDialogMessage, type RemovalDialogMessageHandle } from './RemovalDialogMessage';
import { ManualRevocationConfirmation } from './ManualRevocationConfirmation';
import { RemoveControllerMessage } from './RemoveControllerMessage';
import { useManualRevocationRemoval } from './useManualRevocationRemoval';
import type { TableRowData } from './controllersTableModel';
import { SessionProgressAction } from './SessionProgressAction';

const isRefusal = (error: unknown) => error instanceof PluginApiError && [401, 403].includes(error.status);

export function ControllerDetailsDrawer({
  row,
  onClose,
  onConfigure,
  onResume,
}: {
  row: TableRowData;
  onClose: () => void;
  onConfigure: (id: number) => void;
  onResume: (session: CommissioningSession) => void;
}) {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const { t, tBackendMessage } = useWagoTranslations();
  const controller = row.kind === 'controller' ? row.controller : null;
  const session = row.session;
  const name = controller?.name ?? session?.controllerName ?? controller?.hardwareId ?? t('controllers.enrollment');
  const target =
    controller?.trustState === 'claimed' ? { controller } : session?.managedAccessAvailable ? { session } : null;
  const claimed = controller?.trustState === 'claimed';
  // Without managed SSH access (the same lookup the cleanup uses) removing cannot clean up the device.
  const runtimeStatus = useRuntimeStatus(target).data;
  const unmanaged = claimed && runtimeStatus?.management === 'reenrol_required';
  const removeMutation = useRemoveControllerMutation();
  const manual = useManualRevocationRemoval(controller?.id ?? null);
  const removeMessage = useRef<RemovalDialogMessageHandle>(null);
  const forceMessage = useRef<RemovalDialogMessageHandle>(null);
  // A failed removal also offers force delete, unless the server refused the user.
  const [lastFailure, setLastFailure] = useState<'failed' | 'refused' | null>(null);
  const forceAvailable = claimed && lastFailure !== 'refused' && (unmanaged || lastFailure === 'failed');
  const remove = async (id: number, force: boolean) => {
    const dialog = force ? forceMessage : removeMessage;
    dialog.current?.showError(null);
    if (manual.required && !manual.isRevoked(force)) {
      dialog.current?.showError(t('remove.manualRequired'));
      throw new Error(t('remove.manualRequired'));
    }
    try {
      await manual.submit(id, force, (target, forced) => removeMutation.mutateAsync({ id: target, force: forced }));
      onClose();
    } catch (error) {
      manual.refetchAfter(error);
      dialog.current?.showError(error instanceof Error ? error.message : t('remove.error'));
      // Hiding force delete while its own dialog is open would unmount the dialog and its error.
      if (!force) setLastFailure(isRefusal(error) ? 'refused' : 'failed');
      throw error;
    }
  };
  const configure = () => {
    if (controller) {
      onClose();
      onConfigure(controller.id);
    }
  };
  return (
    <StandardDrawer
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      contentProps={{ placement: 'right' }}
      dialogProps={{ 'aria-label': t('controllers.detailsFor', { name }), className: 'wg:w-full wg:max-w-xl' }}
    >
      <Drawer.Header>
        <Drawer.Heading>{name}</Drawer.Heading>
        <Drawer.CloseTrigger aria-label={t('common.close')} />
      </Drawer.Header>
      <Drawer.Body className="wg:space-y-4">
        <dl className="wg:space-y-2">
          <div>
            <dt className="wg:text-sm wg:text-muted">{t('controllers.hardwareId')}</dt>
            <dd className="wg:break-all">{controller?.hardwareId ?? session?.hardwareId}</dd>
          </div>
          {controller && (
            <div>
              <dt className="wg:text-sm wg:text-muted">{t('controllers.registration')}</dt>
              <dd>{t(`trust.${controller.trustState}`)}</dd>
            </div>
          )}
          {session?.targetHost && (
            <div>
              <dt className="wg:text-sm wg:text-muted">{t('controllers.address')}</dt>
              <dd>{session.targetHost}</dd>
            </div>
          )}
          {controller && (
            <div>
              <dt className="wg:text-sm wg:text-muted">{t('controllers.heartbeat')}</dt>
              <dd>
                {controller.lastHeartbeatAt ? formatDateTime(controller.lastHeartbeatAt) : t('controllers.never')}
              </dd>
            </div>
          )}
          {session?.firmwareBaseline && (
            <div>
              <dt className="wg:text-sm wg:text-muted">{t('controllers.systemFirmware')}</dt>
              <dd>{session.firmwareBaseline}</dd>
            </div>
          )}
          {controller?.trustState === 'claimed' && <ControllerDropCountsRow controllerId={controller.id} />}
        </dl>
        {session && (
          <CommissioningStatus session={session} runtimeUpdate={controller?.connectivity === 'runtime_update'} />
        )}
        {controller?.compatibilityError && (
          <StatusAlert status="warning">{tBackendMessage(controller.compatibilityError)}</StatusAlert>
        )}
        {controller?.trustState === 'claimed' && <ControllerDropCountsWarning controllerId={controller.id} />}
        {target && <RuntimeUpdateDetails target={target} />}
        {controller?.trustState === 'claimed' && <NetworkChangeDetails controllerId={controller.id} />}
        {session?.failureReason && <p role="alert">{tBackendMessage(session.failureReason)}</p>}
      </Drawer.Body>
      <Drawer.Footer className="wg:flex wg:flex-wrap wg:gap-2">
        {controller?.trustState === 'claimed' && <Button onPress={configure}>{t('controllers.configure')}</Button>}
        {session && (
          <SessionProgressAction
            session={session}
            onResume={(value) => {
              onClose();
              onResume(value);
            }}
          />
        )}
        {controller && (
          <ConfirmableButton
            label={t('common.remove')}
            status="error"
            onConfirm={() => remove(controller.id, false)}
            confirm={{
              title: t('remove.title'),
              message: (
                <RemovalDialogMessage ref={removeMessage}>
                  <RemoveControllerMessage
                    controllerId={controller.id}
                    name={controller.name ?? controller.hardwareId}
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
        )}
        {controller && forceAvailable && (
          <ConfirmableButton
            label={t('remove.force')}
            status="error"
            onConfirm={() => remove(controller.id, true)}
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
      </Drawer.Footer>
    </StandardDrawer>
  );
}

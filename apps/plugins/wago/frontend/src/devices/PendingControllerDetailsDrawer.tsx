import { StandardDrawer } from '@attraccess/plugins-frontend-ui';
import { Drawer } from '@heroui/react';
import type { CommissioningSession } from '../api/client';
import { ControllerDetails } from '../controllers/ControllerDetails';
import { ControllerRemoveActions } from '../controllers/ControllerRemoveActions';
import { SessionProgressAction } from '../controllers/SessionProgressAction';
import { useWagoTranslations } from '../i18n';
import type { PendingEntry } from '../controllers/pendingControllers';

interface PendingControllerDetailsDrawerProps {
  entry: PendingEntry;
  onClose: () => void;
  onResume: (session: CommissioningSession) => void;
}

/** Details of a controller that is not enrolled yet or of a setup in progress. */
export function PendingControllerDetailsDrawer({ entry, onClose, onResume }: PendingControllerDetailsDrawerProps) {
  const { t } = useWagoTranslations();
  const controller = entry.kind === 'controller' ? entry.controller : null;
  const session = entry.session;
  const name = controller?.name ?? session?.controllerName ?? controller?.hardwareId ?? t('controllers.enrollment');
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
      <Drawer.Body>
        <ControllerDetails controller={controller} session={session} />
      </Drawer.Body>
      <Drawer.Footer className="wg:flex wg:flex-wrap wg:gap-2">
        {session && (
          <SessionProgressAction
            session={session}
            onResume={(value) => {
              onClose();
              onResume(value);
            }}
          />
        )}
        {controller && <ControllerRemoveActions controller={controller} onRemoved={onClose} />}
      </Drawer.Footer>
    </StandardDrawer>
  );
}

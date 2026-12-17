import { Button, Chip } from '@heroui/react';
import { InfoIcon } from 'lucide-react';
import type { CommissioningSession } from '../api/client';
import { ControllerStatus } from '../controllers/ControllerStatus';
import { isResumable, type PendingEntry } from '../controllers/pendingControllers';
import { useWagoTranslations } from '../i18n';
import { useRuntimeStatus } from '../runtime/useRuntimeStatus';

interface PendingControllerRowProps {
  entry: PendingEntry;
  onClaim: (controllerId: number) => void;
  onResume: (session: CommissioningSession) => void;
  onDetails: () => void;
}

function SessionStatus({ session }: { session: CommissioningSession }) {
  const { t } = useWagoTranslations();
  return (
    <Chip color={session.failureReason ? 'warning' : 'default'} size="sm" variant="soft">
      {t(
        session.state === 'revoked'
          ? 'runtimeManagement.recoveryAvailable'
          : session.failureReason
            ? 'controllers.attention'
            : 'controllers.enrolling',
      )}
    </Chip>
  );
}

function ControllerEntryStatus({ entry }: { entry: Extract<PendingEntry, { kind: 'controller' }> }) {
  const { controller, session } = entry;
  const query = useRuntimeStatus(session?.managedAccessAvailable ? { session } : null);
  return (
    <ControllerStatus
      controller={controller}
      session={session}
      status={query.isError ? undefined : query.data}
      unavailable={query.isError}
    />
  );
}

/** One controller or setup that is not a device yet. */
export function PendingControllerRow({ entry, onClaim, onResume, onDetails }: PendingControllerRowProps) {
  const { t } = useWagoTranslations();
  const { session } = entry;
  const controller = entry.kind === 'controller' ? entry.controller : null;
  const name = controller?.name ?? session?.controllerName ?? controller?.hardwareId ?? session?.hardwareId;
  const subtitle = session?.targetHost || controller?.hardwareId || session?.hardwareId;
  return (
    <li className="wg:flex wg:flex-wrap wg:items-center wg:justify-between wg:gap-3 wg:py-3">
      <div className="wg:min-w-0">
        <div className="wg:truncate wg:font-medium">{name ?? t('controllers.enrollment')}</div>
        <div className="wg:truncate wg:text-xs wg:text-muted">{subtitle}</div>
      </div>
      <div className="wg:flex wg:flex-wrap wg:items-center wg:gap-2">
        {entry.kind === 'controller' ? <ControllerEntryStatus entry={entry} /> : <SessionStatus session={entry.session} />}
        {session && session.state !== 'revoked' && (
          <Button size="sm" variant="secondary" onPress={() => onResume(session)}>
            {t(isResumable(session.state) ? 'controllers.resume' : 'controllers.progress')}
          </Button>
        )}
        {controller && !session && (
          <Button size="sm" onPress={() => onClaim(controller.id)}>
            {t('controllers.claim')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onPress={onDetails}>
          <InfoIcon className="wg:size-4" />
          {t('controllers.details')}
        </Button>
      </div>
    </li>
  );
}

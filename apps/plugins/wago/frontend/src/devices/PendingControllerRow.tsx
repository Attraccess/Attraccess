import { Button } from '@heroui/react';
import { InfoIcon } from 'lucide-react';
import type { CommissioningSession } from '../api/client';
import { isResumable, type PendingEntry } from '../controllers/pendingControllers';
import { useWagoTranslations } from '../i18n';
import { PendingControllerStatus } from './PendingControllerStatus';
import { PendingSessionStatus } from './PendingSessionStatus';

interface PendingControllerRowProps {
  entry: PendingEntry;
  onClaim: (controllerId: number) => void;
  onResume: (session: CommissioningSession) => void;
  onDetails: () => void;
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
        {entry.kind === 'controller' ? (
          <PendingControllerStatus controller={entry.controller} session={entry.session} />
        ) : (
          <PendingSessionStatus session={entry.session} />
        )}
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

import { StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CommissioningSession } from '../api/client';
import { useCommissioningSessionsQuery, useControllersQuery } from '../api/queries';
import { CommissioningModal } from '../commissioning/CommissioningModal';
import { ControllerDetails } from '../controllers/ControllerDetails';
import { ControllerRemoveActions } from '../controllers/ControllerRemoveActions';
import { sessionOf } from '../controllers/pendingControllers';
import { SessionProgressAction } from '../controllers/SessionProgressAction';
import { useWagoTranslations } from '../i18n';

interface WagoControllerSectionProps {
  deviceId: string;
}

/** The Settings card of a controller: its details, software, network, setup progress and removal. */
export function WagoControllerSection({ deviceId }: WagoControllerSectionProps) {
  const { t } = useWagoTranslations();
  const navigate = useNavigate();
  const controllersQuery = useControllersQuery();
  const sessionsQuery = useCommissioningSessionsQuery();
  const [commissioningSession, setCommissioningSession] = useState<CommissioningSession | null>(null);
  const [isCommissioningOpen, setCommissioningOpen] = useState(false);

  if (controllersQuery.isPending) return <TableDataLoadingIndicator />;
  const controller = controllersQuery.data?.find((candidate) => String(candidate.id) === deviceId);
  if (!controller)
    return (
      <StatusAlert status={controllersQuery.isError ? 'danger' : 'warning'}>
        {controllersQuery.isError && controllersQuery.error instanceof Error
          ? controllersQuery.error.message
          : t('deviceUi.section.notFound')}
      </StatusAlert>
    );
  const session = sessionOf(controller, sessionsQuery.data ?? []);
  // The session shown by the drawer follows the live list, as the setup progresses.
  const openSession = commissioningSession
    ? (sessionsQuery.data?.find((candidate) => candidate.id === commissioningSession.id) ?? commissioningSession)
    : null;

  return (
    <div className="wg:flex wg:flex-col wg:gap-4">
      <ControllerDetails controller={controller} session={session} />
      <div className="wg:flex wg:flex-wrap wg:gap-2">
        {session && (
          <SessionProgressAction
            session={session}
            onResume={(value) => {
              setCommissioningSession(value);
              setCommissioningOpen(true);
            }}
          />
        )}
        <ControllerRemoveActions controller={controller} onRemoved={() => navigate('/devices')} />
      </div>
      <CommissioningModal
        isOpen={isCommissioningOpen}
        session={openSession}
        onConfigure={(controllerId) => {
          setCommissioningOpen(false);
          setCommissioningSession(null);
          navigate(`/devices/wago/${controllerId}/configuration`);
        }}
        onOpenChange={(open) => {
          setCommissioningOpen(open);
          if (!open) setCommissioningSession(null);
        }}
      />
    </div>
  );
}

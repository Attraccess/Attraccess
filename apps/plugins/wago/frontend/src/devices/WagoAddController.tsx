import { Button, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { PlusIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CommissioningSession } from '../api/client';
import { useCommissioningSessionsQuery, useControllersQuery } from '../api/queries';
import { CommissioningModal } from '../commissioning/CommissioningModal';
import { ClaimControllerForm } from '../controllers/ClaimControllerForm';
import { pendingEntries } from '../controllers/pendingControllers';
import { useWagoTranslations } from '../i18n';
import { PendingControllerDetailsDrawer } from './PendingControllerDetailsDrawer';
import { PendingControllerRow } from './PendingControllerRow';

interface WagoAddControllerProps {
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/** Adding a WAGO controller: commission a new CC100, continue a setup, or enroll a controller that reported itself. */
export function WagoAddController({ onAdded, onCancel }: WagoAddControllerProps) {
  const { t } = useWagoTranslations();
  const controllersQuery = useControllersQuery();
  const sessionsQuery = useCommissioningSessionsQuery();
  const [claimControllerId, setClaimControllerId] = useState<number | null>(null);
  const [isCommissioningOpen, setCommissioningOpen] = useState(false);
  const [commissioningSession, setCommissioningSession] = useState<CommissioningSession | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    setCommissioningSession((session) =>
      session ? (sessionsQuery.data?.find((candidate) => candidate.id === session.id) ?? session) : null,
    );
  }, [sessionsQuery.data]);

  const failedQueries = [controllersQuery, sessionsQuery].filter((query) => query.isError);
  const hasLoadError = failedQueries.length > 0;
  const hasData = controllersQuery.data !== undefined && sessionsQuery.data !== undefined;
  const isLoading = !hasLoadError && (controllersQuery.isPending || sessionsQuery.isPending);
  const showList = !isLoading && (!hasLoadError || hasData);
  const isRetrying = failedQueries.some((query) => query.isFetching);
  const loadErrorMessage = failedQueries
    .map((query) => (query.error instanceof Error ? query.error.message : undefined))
    .find(Boolean);
  const retry = () => failedQueries.forEach((query) => void query.refetch({ cancelRefetch: false }));
  const entries = pendingEntries(controllersQuery.data ?? [], sessionsQuery.data ?? []);
  const selected = entries.find((entry) => entry.key === selectedKey);
  const added = (controllerId: number) => onAdded(String(controllerId));
  const resume = (session: CommissioningSession) => {
    setCommissioningSession(session);
    setCommissioningOpen(true);
  };

  if (claimControllerId !== null)
    return (
      <ClaimControllerForm
        key={claimControllerId}
        controllerId={claimControllerId}
        onClaimed={added}
        onCancel={() => setClaimControllerId(null)}
      />
    );

  return (
    <div className="wg:flex wg:flex-col wg:gap-6">
      <section className="wg:flex wg:flex-col wg:items-start wg:gap-2">
        <p className="wg:text-sm wg:text-muted">{t('deviceUi.add.commissionHint')}</p>
        <Button onPress={() => setCommissioningOpen(true)}>
          <PlusIcon className="wg:size-4" />
          {t('deviceUi.add.commission')}
        </Button>
      </section>

      <section className="wg:flex wg:flex-col wg:gap-2">
        <h2 className="wg:text-lg wg:font-semibold">{t('deviceUi.add.pendingTitle')}</h2>
        <p className="wg:text-sm wg:text-muted">{t('deviceUi.add.pendingHint')}</p>
        {hasLoadError && hasData && <StatusAlert status="warning" title={t('deviceUi.add.refreshError')} />}
        {hasLoadError && !hasData && (
          <>
            <StatusAlert status="danger" title={t('deviceUi.add.loadError')}>
              {loadErrorMessage}
            </StatusAlert>
            <div>
              <Button size="sm" variant="secondary" isPending={isRetrying} onPress={retry}>
                {t('deviceUi.add.retry')}
              </Button>
            </div>
          </>
        )}
        {isLoading && <TableDataLoadingIndicator />}
        {showList && entries.length === 0 && (
          <p className="wg:text-sm wg:text-muted">{t('deviceUi.add.pendingEmpty')}</p>
        )}
        {showList && entries.length > 0 && (
          <ul className="wg:divide-y wg:divide-separator">
            {entries.map((entry) => (
              <PendingControllerRow
                key={entry.key}
                entry={entry}
                onClaim={setClaimControllerId}
                onResume={resume}
                onDetails={() => setSelectedKey(entry.key)}
              />
            ))}
          </ul>
        )}
      </section>

      <div className="wg:flex wg:justify-end">
        <Button variant="secondary" onPress={onCancel}>
          {t('deviceUi.add.cancel')}
        </Button>
      </div>

      {selected && (
        <PendingControllerDetailsDrawer
          key={selected.key}
          entry={selected}
          onClose={() => setSelectedKey(null)}
          onResume={resume}
        />
      )}
      <CommissioningModal
        isOpen={isCommissioningOpen}
        session={commissioningSession}
        onConfigure={(controllerId) => {
          setCommissioningOpen(false);
          setCommissioningSession(null);
          added(controllerId);
        }}
        onOpenChange={(open) => {
          setCommissioningOpen(open);
          if (!open) setCommissioningSession(null);
        }}
      />
    </div>
  );
}

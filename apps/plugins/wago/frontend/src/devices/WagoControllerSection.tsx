import { Button, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isManagementBusy, useControllersQuery, useManagementQuery, useSetupsQuery } from '../api/queries';
import { ChangeConnectionDialog } from '../controllers/ChangeConnectionDialog';
import { ControllerDetails } from '../controllers/ControllerDetails';
import { ControllerRemoveActions } from '../controllers/ControllerRemoveActions';
import { ProgressNote } from '../controllers/ProgressNote';
import { RootPasswordButton } from '../controllers/RootPasswordButton';
import { useWagoTranslations } from '../i18n';

interface WagoControllerSectionProps {
  deviceId: string;
}

/** The Settings card of a controller: its details, software, connection, an unfinished setup and removal. */
export function WagoControllerSection({ deviceId }: WagoControllerSectionProps) {
  const { t, tBackendMessage } = useWagoTranslations();
  const navigate = useNavigate();
  const controllersQuery = useControllersQuery();
  const setups = useSetupsQuery().data ?? [];
  const controller = controllersQuery.data?.find((candidate) => String(candidate.id) === deviceId);
  const claimed = controller?.trustState === 'claimed';
  const managementQuery = useManagementQuery(controller?.id ?? 0, claimed);
  const management = claimed ? managementQuery.data : undefined;
  // The buttons depend on the answer, so they appear together with it. A failed query is pending again on each retry,
  // which must not take them away.
  const loading = claimed && !managementQuery.isFetched;
  const busy = isManagementBusy(management);
  const [changing, setChanging] = useState(false);

  if (controllersQuery.isPending) return <TableDataLoadingIndicator />;
  if (!controller)
    return (
      <StatusAlert status={controllersQuery.isError ? 'danger' : 'warning'}>
        {controllersQuery.isError && controllersQuery.error instanceof Error
          ? tBackendMessage(controllersQuery.error.message)
          : t('deviceUi.section.notFound')}
      </StatusAlert>
    );
  const setup = setups.find((candidate) => candidate.controllerId === controller.id);
  const ready = management?.access === 'ready';
  // A failure panel has its own button for what follows it, so the row below leaves that one out.
  const failedConnection = ready && management.connection.state === 'failed' && !!management.connection.failure;
  const failedUpdate = ready && management.software.state === 'failed' && !!management.software.failure;
  const setUpAgain = () => {
    const params = new URLSearchParams({
      again: String(controller.id),
      name: controller.name ?? controller.hardwareId,
    });
    if (management?.address) params.set('address', management.address);
    navigate(`/devices/new/wago?${params}`);
  };

  return (
    <div className="wg:flex wg:flex-col wg:gap-4">
      {setup && (
        <StatusAlert status="warning" title={t('deviceUi.section.setupUnfinished')}>
          <Button size="sm" variant="secondary" onPress={() => navigate(`/devices/new/wago?setup=${setup.id}`)}>
            {t(setup.state === 'failed' ? 'deviceUi.section.retrySetup' : 'deviceUi.section.openSetup')}
          </Button>
        </StatusAlert>
      )}
      {claimed && managementQuery.isError && <StatusAlert status="warning">{t('management.unavailable')}</StatusAlert>}
      <ControllerDetails
        controller={controller}
        management={management}
        setupUnfinished={!!setup}
        onChangeConnection={() => setChanging(true)}
        onSetUpAgain={setup ? undefined : setUpAgain}
      />
      {loading ? (
        <ProgressNote text={t('management.loading')} />
      ) : (
        <div className="wg:flex wg:flex-wrap wg:gap-2">
          {ready && !failedConnection && (
            <Button variant="secondary" isDisabled={busy} onPress={() => setChanging(true)}>
              {t('management.connection.change')}
            </Button>
          )}
          {claimed && !setup && !failedUpdate && (
            <Button
              variant={management?.access === 'setup-required' ? 'primary' : 'secondary'}
              isDisabled={busy}
              onPress={setUpAgain}
            >
              {t('management.setUpAgain')}
            </Button>
          )}
          {claimed && <RootPasswordButton key={controller.id} controllerId={controller.id} />}
          <ControllerRemoveActions
            controller={controller}
            isDisabled={busy}
            onRemoved={(logins) =>
              logins.length ? navigate('/wago/removed', { state: { logins } }) : navigate('/devices')
            }
          />
        </div>
      )}
      {changing && management && (
        <ChangeConnectionDialog
          controllerId={controller.id}
          management={management}
          onClose={() => setChanging(false)}
        />
      )}
    </div>
  );
}

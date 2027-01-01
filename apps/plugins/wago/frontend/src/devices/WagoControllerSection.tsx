import { Button, StatusAlert, StatusDialog, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LeftoverLogin } from '../../../shared/management';
import { useControllersQuery, useManagementQuery, useSetupsQuery } from '../api/queries';
import { ChangeConnectionDialog } from '../controllers/ChangeConnectionDialog';
import { ControllerDetails } from '../controllers/ControllerDetails';
import { ControllerRemoveActions } from '../controllers/ControllerRemoveActions';
import { LeftoverLoginList } from '../controllers/LeftoverLoginList';
import { RootPasswordButton } from '../controllers/RootPasswordButton';
import { useWagoTranslations } from '../i18n';

interface WagoControllerSectionProps {
  deviceId: string;
}

/** The Settings card of a controller: its details, software, connection, an unfinished setup and removal. */
export function WagoControllerSection({ deviceId }: WagoControllerSectionProps) {
  const { t } = useWagoTranslations();
  const navigate = useNavigate();
  const controllersQuery = useControllersQuery();
  const setups = useSetupsQuery().data ?? [];
  const controller = controllersQuery.data?.find((candidate) => String(candidate.id) === deviceId);
  const claimed = controller?.trustState === 'claimed';
  const managementQuery = useManagementQuery(controller?.id ?? 0, claimed);
  const management = claimed ? managementQuery.data : undefined;
  const [changing, setChanging] = useState(false);
  // Kept here: the notice must outlive the removed controller.
  const [leftovers, setLeftovers] = useState<LeftoverLogin[]>([]);

  const leftoverNotice = (
    <StatusDialog
      isOpen={leftovers.length > 0}
      status="warning"
      title={t('remove.leftoverTitle')}
      onClose={() => navigate('/devices')}
    >
      <LeftoverLoginList logins={leftovers} />
    </StatusDialog>
  );

  if (controllersQuery.isPending) return <TableDataLoadingIndicator />;
  if (!controller)
    return leftovers.length > 0 ? (
      leftoverNotice
    ) : (
      <StatusAlert status={controllersQuery.isError ? 'danger' : 'warning'}>
        {controllersQuery.isError && controllersQuery.error instanceof Error
          ? controllersQuery.error.message
          : t('deviceUi.section.notFound')}
      </StatusAlert>
    );
  const setup = setups.find((candidate) => candidate.controllerId === controller.id);
  const ready = management?.access === 'ready';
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
      <div className="wg:flex wg:flex-wrap wg:gap-2">
        {ready && (
          <Button variant="secondary" onPress={() => setChanging(true)}>
            {t('management.connection.change')}
          </Button>
        )}
        {claimed && !setup && (
          <Button variant={management?.access === 'setup-required' ? 'primary' : 'secondary'} onPress={setUpAgain}>
            {t('management.setUpAgain')}
          </Button>
        )}
        {claimed && <RootPasswordButton key={controller.id} controllerId={controller.id} />}
        <ControllerRemoveActions
          controller={controller}
          onRemoved={(logins) => (logins.length ? setLeftovers(logins) : navigate('/devices'))}
        />
      </div>
      {changing && management && (
        <ChangeConnectionDialog
          controllerId={controller.id}
          management={management}
          onClose={() => setChanging(false)}
        />
      )}
      {leftoverNotice}
    </div>
  );
}

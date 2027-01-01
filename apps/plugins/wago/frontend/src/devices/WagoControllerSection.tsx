import { Button, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { useControllersQuery, useSetupsQuery } from '../api/queries';
import { ControllerDetails } from '../controllers/ControllerDetails';
import { ControllerRemoveActions } from '../controllers/ControllerRemoveActions';
import { useWagoTranslations } from '../i18n';

interface WagoControllerSectionProps {
  deviceId: string;
}

/** The Settings card of a controller: its details, software, network, an unfinished setup and removal. */
export function WagoControllerSection({ deviceId }: WagoControllerSectionProps) {
  const { t } = useWagoTranslations();
  const navigate = useNavigate();
  const controllersQuery = useControllersQuery();
  const setups = useSetupsQuery().data ?? [];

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
  const setup = setups.find((candidate) => candidate.controllerId === controller.id);

  return (
    <div className="wg:flex wg:flex-col wg:gap-4">
      {setup && (
        <StatusAlert status="warning" title={t('deviceUi.section.setupUnfinished')}>
          <Button size="sm" variant="secondary" onPress={() => navigate(`/devices/new/wago?setup=${setup.id}`)}>
            {t(setup.state === 'failed' ? 'deviceUi.section.retrySetup' : 'deviceUi.section.openSetup')}
          </Button>
        </StatusAlert>
      )}
      <ControllerDetails controller={controller} setupUnfinished={!!setup} />
      <div className="wg:flex wg:flex-wrap wg:gap-2">
        <ControllerRemoveActions controller={controller} onRemoved={() => navigate('/devices')} />
      </div>
    </div>
  );
}

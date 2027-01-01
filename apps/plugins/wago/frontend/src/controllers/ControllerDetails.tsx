import { useDateTimeFormatter, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { WagoController } from '../api/client';
import { ControllerDropCountsRow, ControllerDropCountsWarning } from '../diagnostics/DropCounts';
import { useWagoTranslations } from '../i18n';
import { NetworkChangeDetails } from '../runtime/NetworkChangeDetails';
import { RuntimeUpdateDetails } from '../runtime/RuntimeUpdateDetails';
import { useRuntimeStatus } from '../runtime/useRuntimeStatus';
import { ControllerModelFact } from './ControllerModelFact';
import { ControllerStatus } from './ControllerStatus';

interface ControllerDetailsProps {
  controller: WagoController;
  setupUnfinished: boolean;
}

/** What is known about a controller: identity, status, software and network. */
export function ControllerDetails({ controller, setupUnfinished }: ControllerDetailsProps) {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const { t, tBackendMessage } = useWagoTranslations();
  const claimed = controller.trustState === 'claimed';
  const runtimeStatus = useRuntimeStatus(claimed ? controller : null);
  return (
    <div className="wg:space-y-4">
      <dl className="wg:space-y-2">
        <div>
          <dt className="wg:text-sm wg:text-muted">{t('controllers.status')}</dt>
          <dd>
            <ControllerStatus
              controller={controller}
              status={runtimeStatus.isError ? undefined : runtimeStatus.data}
              unavailable={runtimeStatus.isError}
              setupUnfinished={setupUnfinished}
            />
          </dd>
        </div>
        <div>
          <dt className="wg:text-sm wg:text-muted">{t('controllers.hardwareId')}</dt>
          <dd className="wg:break-all">{controller.hardwareId}</dd>
        </div>
        <div>
          <dt className="wg:text-sm wg:text-muted">{t('controllers.registration')}</dt>
          <dd>{t(`trust.${controller.trustState}`)}</dd>
        </div>
        <ControllerModelFact controller={controller} />
        {runtimeStatus.data?.address && (
          <div>
            <dt className="wg:text-sm wg:text-muted">{t('controllers.address')}</dt>
            <dd>{runtimeStatus.data.address}</dd>
          </div>
        )}
        <div>
          <dt className="wg:text-sm wg:text-muted">{t('controllers.heartbeat')}</dt>
          <dd>{controller.lastHeartbeatAt ? formatDateTime(controller.lastHeartbeatAt) : t('controllers.never')}</dd>
        </div>
        {runtimeStatus.data?.firmware && (
          <div>
            <dt className="wg:text-sm wg:text-muted">{t('controllers.systemFirmware')}</dt>
            <dd>{runtimeStatus.data.firmware}</dd>
          </div>
        )}
        {claimed && <ControllerDropCountsRow controllerId={controller.id} />}
      </dl>
      {controller.compatibilityError && (
        <StatusAlert status="warning">{tBackendMessage(controller.compatibilityError)}</StatusAlert>
      )}
      {claimed && <ControllerDropCountsWarning controllerId={controller.id} />}
      {claimed && <RuntimeUpdateDetails controller={controller} />}
      {claimed && <NetworkChangeDetails controllerId={controller.id} />}
    </div>
  );
}

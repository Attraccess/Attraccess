import { useDateTimeFormatter, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { CommissioningSession, WagoController } from '../api/client';
import { ControllerDropCountsRow, ControllerDropCountsWarning } from '../diagnostics/DropCounts';
import { firmwareBaselineValue } from '../commissioning/status/firmwareBaselineValue';
import { useWagoTranslations } from '../i18n';
import { NetworkChangeDetails } from '../runtime/NetworkChangeDetails';
import { RuntimeUpdateDetails } from '../runtime/RuntimeUpdateDetails';
import { useRuntimeStatus } from '../runtime/useRuntimeStatus';
import { CommissioningStatus } from './CommissioningStatus';
import { ControllerModelFact } from './ControllerModelFact';
import { ControllerStatus } from './ControllerStatus';
import { SetupNotice } from './SetupNotice';

interface ControllerDetailsProps {
  controller: WagoController | null;
  session: CommissioningSession | null;
}

/** What is known about a controller or setup: identity, status, software, network and the commissioning state. */
export function ControllerDetails({ controller, session }: ControllerDetailsProps) {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const { t, tBackendMessage } = useWagoTranslations();
  const claimed = controller?.trustState === 'claimed';
  const target = claimed ? { controller } : session?.managedAccessAvailable ? { session } : null;
  const runtimeStatus = useRuntimeStatus(target);
  return (
    <div className="wg:space-y-4">
      <dl className="wg:space-y-2">
        {controller && (
          <div>
            <dt className="wg:text-sm wg:text-muted">{t('controllers.status')}</dt>
            <dd>
              <ControllerStatus
                controller={controller}
                session={session}
                status={runtimeStatus.isError ? undefined : runtimeStatus.data}
                unavailable={runtimeStatus.isError}
              />
            </dd>
          </div>
        )}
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
        <ControllerModelFact controller={controller} session={session} />
        {session?.targetHost && (
          <div>
            <dt className="wg:text-sm wg:text-muted">{t('controllers.address')}</dt>
            <dd>{session.targetHost}</dd>
          </div>
        )}
        {controller && (
          <div>
            <dt className="wg:text-sm wg:text-muted">{t('controllers.heartbeat')}</dt>
            <dd>{controller.lastHeartbeatAt ? formatDateTime(controller.lastHeartbeatAt) : t('controllers.never')}</dd>
          </div>
        )}
        {session?.firmwareBaseline && (
          <div>
            <dt className="wg:text-sm wg:text-muted">{t('controllers.systemFirmware')}</dt>
            <dd>{firmwareBaselineValue(session.firmwareBaseline, t)}</dd>
          </div>
        )}
        {claimed && <ControllerDropCountsRow controllerId={controller.id} />}
      </dl>
      {session && (
        <CommissioningStatus session={session} runtimeUpdate={controller?.connectivity === 'runtime_update'} />
      )}
      {controller?.compatibilityError && (
        <StatusAlert status="warning">{tBackendMessage(controller.compatibilityError)}</StatusAlert>
      )}
      {claimed && <ControllerDropCountsWarning controllerId={controller.id} />}
      {target && <RuntimeUpdateDetails target={target} />}
      {claimed && <NetworkChangeDetails controllerId={controller.id} />}
      {session && <SetupNotice session={session} controller={controller} />}
    </div>
  );
}

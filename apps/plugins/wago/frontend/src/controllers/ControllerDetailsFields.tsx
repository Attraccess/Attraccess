import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import type { CommissioningSession, WagoController } from '../api/client';
import { ControllerDropCountsRow } from '../diagnostics/DropCounts';
import { useWagoTranslations } from '../i18n';

/** The hardware, registration, address, heartbeat and firmware facts of the details drawer. */
export function ControllerDetailsFields({
  controller,
  session,
}: {
  controller: WagoController | null;
  session: CommissioningSession | null;
}) {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const { t } = useWagoTranslations();
  return (
    <dl className="wg:space-y-2">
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
          <dd>{session.firmwareBaseline}</dd>
        </div>
      )}
      {controller?.trustState === 'claimed' && <ControllerDropCountsRow controllerId={controller.id} />}
    </dl>
  );
}

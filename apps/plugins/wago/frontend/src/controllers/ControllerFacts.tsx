import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { cc100VariantOf } from '../../../shared/cc100-variants';
import type { CommissioningSession, WagoController } from '../api/client';
import { ControllerDropCountsRow } from '../diagnostics/DropCounts';
import { useWagoTranslations } from '../i18n';

/** The facts list at the top of the controller details drawer. */
export function ControllerFacts({
  controller,
  session,
}: {
  controller: WagoController | null;
  session: CommissioningSession | null | undefined;
}) {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const { t } = useWagoTranslations();
  // A controller recorded before variants were stored is a 751-9301; a session knows its model only after delivery read it.
  const model = controller
    ? cc100VariantOf(controller.controllerModel).model
    : session?.controllerModel
      ? cc100VariantOf(session.controllerModel).model
      : null;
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
      {model && (
        <div>
          <dt className="wg:text-sm wg:text-muted">{t('controllers.controllerModel')}</dt>
          <dd>{t('controllers.controllerModelValue', { model })}</dd>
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

import { cc100VariantOf } from '../../../shared/cc100-variants';
import type { CommissioningSession, WagoController } from '../api/client';
import { useWagoTranslations } from '../i18n';

/** The "Controller model" row of the controller details, for a controller or a setup that has read its model. */
export function ControllerModelFact({
  controller,
  session,
}: {
  controller: WagoController | null;
  session: CommissioningSession | null;
}) {
  const { t } = useWagoTranslations();
  // A controller recorded before variants were stored is a 751-9301; a session knows its model only after delivery read it.
  const recorded = controller ? controller.controllerModel : session?.controllerModel;
  if (!controller && !recorded) return null;
  return (
    <div>
      <dt className="wg:text-sm wg:text-muted">{t('controllers.controllerModel')}</dt>
      <dd>{t('controllers.controllerModelValue', { model: cc100VariantOf(recorded).model })}</dd>
    </div>
  );
}

import { cc100VariantOf } from '../../../shared/cc100-variants';
import type { WagoController } from '../api/client';
import { useWagoTranslations } from '../i18n';

/** The "Controller model" row of the controller details. */
export function ControllerModelFact({ controller }: { controller: WagoController }) {
  const { t } = useWagoTranslations();
  return (
    <div>
      <dt className="wg:text-sm wg:text-muted">{t('controllers.controllerModel')}</dt>
      <dd>{t('controllers.controllerModelValue', { model: cc100VariantOf(controller.controllerModel).model })}</dd>
    </div>
  );
}

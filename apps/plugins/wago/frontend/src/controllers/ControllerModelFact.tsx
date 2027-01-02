import { cc100VariantOf } from '../../../shared/cc100-variants';
import type { WagoController } from '../api/client';
import { useWagoTranslations } from '../i18n';

/** The "Controller model" row of the controller details, with the firmware the setup read. */
export function ControllerModelFact({
  controller,
  firmware,
}: {
  controller: WagoController;
  firmware?: string | null;
}) {
  const { t } = useWagoTranslations();
  const model = cc100VariantOf(controller.controllerModel).model;
  return (
    <div>
      <dt className="wg:text-sm wg:text-muted">{t('controllers.controllerModel')}</dt>
      <dd>
        {firmware
          ? t('controllers.controllerModelFirmware', { model, firmware })
          : t('controllers.controllerModelValue', { model })}
      </dd>
    </div>
  );
}

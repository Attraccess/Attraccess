import { Chip } from '@heroui/react';
import type { RuntimeUpdateStatus, WagoController } from '../api/client';
import { useWagoTranslations } from '../i18n';
import { controllerStatusLabel } from './controllerStatusLabel';

export function ControllerStatus({
  controller,
  status,
  unavailable,
  setupUnfinished,
}: {
  controller: WagoController;
  status?: RuntimeUpdateStatus;
  unavailable: boolean;
  setupUnfinished: boolean;
}) {
  const { t } = useWagoTranslations();
  const { key, color } = controllerStatusLabel({ controller, status, unavailable, setupUnfinished });
  return (
    <div className="wg:space-y-1">
      <Chip size="sm" variant="soft" color={color}>
        {t(key)}
      </Chip>
    </div>
  );
}

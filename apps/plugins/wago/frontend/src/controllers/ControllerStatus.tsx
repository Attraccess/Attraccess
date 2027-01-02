import { Chip } from '@heroui/react';
import type { WagoController } from '../api/client';
import { useWagoTranslations } from '../i18n';
import { controllerStatusLabel } from './controllerStatusLabel';

export function ControllerStatus({
  controller,
  setupUnfinished,
}: {
  controller: WagoController;
  setupUnfinished: boolean;
}) {
  const { t } = useWagoTranslations();
  const { key, color } = controllerStatusLabel(controller, setupUnfinished);
  return (
    <Chip size="sm" variant="soft" color={color}>
      {t(key)}
    </Chip>
  );
}

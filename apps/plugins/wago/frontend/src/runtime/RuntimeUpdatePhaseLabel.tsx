import type { RuntimeUpdateStatus, WagoController } from '../api/client';
import { useWagoTranslations } from '../i18n';
import { isRebuildSkipped } from './isRebuildSkipped';

/** One short line for the update state; checking an installed runtime is never presented as an update. */
export function RuntimeUpdatePhaseLabel({
  status,
  connectivity,
}: {
  status: RuntimeUpdateStatus;
  connectivity?: WagoController['connectivity'];
}) {
  const { t } = useWagoTranslations();
  const { update } = status;
  if (connectivity === 'runtime_check' || (update?.verificationOnly && update.phase === 'preparing'))
    return t('connectivity.runtime_check');
  if (status.runtimeUpdateRequired && update?.phase === 'current') return t('connectivity.runtime_update');
  if (!update) return t('runtimeManagement.waiting');
  return t(isRebuildSkipped(update) ? 'runtimeManagement.rebuildSkipped' : `runtimeManagement.phases.${update.phase}`);
}

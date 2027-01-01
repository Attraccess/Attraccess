// A running change of the filament: of which spool, and how far it is.
import { Spinner } from '@heroui/react';
import type { FilamentChange } from '../../../../shared/filament/change';
import { slotLabel } from '../../../../shared/filament/layout';
import type { MachineView, MaterialSlot } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { ChangeSteps } from './ChangeSteps';
import { materialText } from './slotText';

const TITLE = { load: 'filament.loadingSlot', unload: 'filament.unloadingSlot' } as const;

interface ChangeStatusProps {
  change: FilamentChange;
  slot: MaterialSlot | null;
  step: NonNullable<MachineView['filament']['operation']>['step'];
}

export function ChangeStatus({ change, slot, step }: ChangeStatusProps) {
  const { t } = usePrinterTranslations();
  const title =
    change.kind !== 'other' && slot
      ? t(TITLE[change.kind], { slot: `${slotLabel(slot)}, ${materialText(slot, t)}` })
      : [t(`filament.steps.${step}`), slot && slotLabel(slot)].filter(Boolean).join(' · ');
  return (
    <div role="status" data-cy="printers-filament-progress">
      <p className="pr:flex pr:items-center pr:gap-2 pr:font-semibold">
        {!change.steps.length && <Spinner size="sm" aria-hidden />}
        {title}
      </p>
      {change.steps.length > 0 && <ChangeSteps change={change} />}
    </div>
  );
}

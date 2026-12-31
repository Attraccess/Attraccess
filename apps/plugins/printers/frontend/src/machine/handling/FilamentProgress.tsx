import { Spinner } from '@heroui/react';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { slotName } from '../../shared/slotName';

/** What the changer or the filament path does at the moment. Read out when it changes. */
export function FilamentProgress({ view }: { view: MachineView }) {
  const { t } = usePrinterTranslations();
  const { operation } = view.filament;
  const slot = operation && view.materials.find((item) => item.slot === operation.slot);
  return (
    <div role="status" className="pr:empty:hidden" data-cy="printers-filament-progress">
      {operation && (
        <span className="pr:flex pr:items-center pr:gap-2 pr:text-sm">
          <Spinner size="sm" aria-hidden />
          {[t(`filament.steps.${operation.step}`), slot && slotName(slot.name, t)].filter(Boolean).join(' · ')}
        </span>
      )}
    </div>
  );
}

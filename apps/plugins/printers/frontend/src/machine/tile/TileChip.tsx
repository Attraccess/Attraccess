import { Chip } from '@heroui/react';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { StateChip } from '../../shared/StateChip';
import { isWorking } from '../../../../shared/machine/canHandle';

/** The state of the printer; what goes on with its filament comes first. */
export function TileChip({ view }: { view: MachineView }) {
  const { t } = usePrinterTranslations();
  const { operation, problem } = view.filament;
  if (!view.online || (!problem && !isWorking(view))) return <StateChip online={view.online} state={view.state} />;
  if (problem)
    return (
      <Chip variant="soft" color="warning" data-cy="printers-state">
        {t('state.needsHelp')}
      </Chip>
    );
  return (
    <Chip variant="soft" color="accent" data-cy="printers-state">
      {t(!operation ? 'state.drying' : operation.step === 'homing' ? 'state.homing' : 'state.changing')}
    </Chip>
  );
}

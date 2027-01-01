import { Chip } from '@heroui/react';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { StateChip } from '../../shared/StateChip';
import { workOf } from '../../../../shared/machine/canHandle';

/** The state of the printer; what goes on with its filament comes first. */
export function TileChip({ view }: { view: MachineView }) {
  const { t } = usePrinterTranslations();
  const work = workOf(view);
  if (!work) return <StateChip online={view.online} state={view.state} />;
  return (
    <Chip variant="soft" color={work === 'needsHelp' ? 'warning' : 'accent'} data-cy="printers-state">
      {t(`state.${work}`)}
    </Chip>
  );
}

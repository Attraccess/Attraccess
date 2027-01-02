import { Chip } from '@heroui/react';
import type { PrinterState } from '../api';
import { usePrinterTranslations } from '../i18n';
import { stateColor } from './format';

export function StateChip({ online, state }: { online: boolean; state: PrinterState | null }) {
  const { t } = usePrinterTranslations();
  return (
    <Chip variant="soft" color={stateColor(online, state)} data-cy="printers-state">
      {t(!online ? 'state.offline' : `state.${state ?? 'unknown'}`)}
    </Chip>
  );
}

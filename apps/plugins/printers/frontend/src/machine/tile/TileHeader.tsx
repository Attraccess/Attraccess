import { PrinterIcon } from 'lucide-react';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { LightButton } from '../LightButton';
import { TileChip } from './TileChip';

/** Which printer this is, how it is and how hot, with the light. */
export function TileHeader({ view, onDone }: { view: MachineView; onDone: () => unknown }) {
  const { t } = usePrinterTranslations();
  const { nozzle, bed } = view.temperatures ?? { nozzle: null, bed: null };
  const warmth = [
    nozzle != null && t('card.nozzle', { value: Math.round(nozzle) }),
    bed != null && t('card.bed', { value: Math.round(bed) }),
  ].filter(Boolean);
  return (
    <div className="pr:flex pr:min-h-9 pr:items-center pr:gap-2">
      <PrinterIcon className="pr:size-5 pr:shrink-0" aria-hidden />
      <h2 className="pr:min-w-0 pr:truncate pr:text-base pr:font-semibold">{view.name}</h2>
      <TileChip view={view} />
      <span className="pr:flex-1" />
      {view.online && warmth.length > 0 && (
        <span
          className="pr:hidden pr:shrink-0 pr:text-sm pr:text-muted pr:tabular-nums pr:@lg:inline"
          data-cy="printers-warmth"
        >
          {warmth.join(', ')}
        </span>
      )}
      <LightButton view={view} onDone={onDone} />
    </div>
  );
}

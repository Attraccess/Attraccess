// Which filament is in the print head while nothing happens with it.
import { slotLabel } from '../../../../shared/filament/layout';
import { isFree, isReady } from '../../../../shared/machine/canHandle';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { materialText } from './slotText';

export function LoadedFilament({ view, inCharge }: { view: MachineView; inCharge: boolean }) {
  const { t } = usePrinterTranslations();
  const { materials } = view;
  if (materials.length === 0) return <p className="pr:text-muted">{t('filament.notReported')}</p>;
  const active = materials.filter((slot) => slot.active);
  const canLoad = view.capabilities.includes('load');
  const why = isReady(view) ? null : isFree(view) ? 'filament.afterDrying' : 'filament.whenReady';
  return (
    <>
      {active.length > 0 && <p className="pr:text-[13px] pr:text-muted">{t('filament.loadedNow')}</p>}
      <p className="pr:font-semibold">
        {active.length > 0
          ? active.map((slot) => `${slotLabel(slot)}: ${materialText(slot, t)}`).join(' · ')
          : t('filament.nothingLoaded')}
      </p>
      {!active.length && canLoad && isReady(view) && (
        <p className="pr:text-[13px] pr:text-muted">{t('filament.chooseLoad')}</p>
      )}
      {inCharge && canLoad && why && <p className="pr:text-[13px] pr:text-muted">{t(why)}</p>}
      {inCharge && !canLoad && <p className="pr:text-[13px] pr:text-muted">{t('filament.atThePrinter')}</p>}
    </>
  );
}

import { Button } from '@attraccess/plugins-frontend-ui';
import { ThermometerIcon } from 'lucide-react';
import { usePrinterTranslations } from '../../i18n';

/** A printer that cannot load filament by itself: how to do it by hand, and the way to the heaters it takes. */
export function ManualFilament({ onHeat }: { onHeat: () => void }) {
  const { t } = usePrinterTranslations();
  return (
    <div className="pr:flex pr:flex-col pr:items-start pr:gap-4 pr:text-sm" data-cy="printers-filament-manual">
      <dl className="pr:grid pr:gap-4 pr:@lg:grid-cols-2">
        <div>
          <dt className="pr:mb-1 pr:font-semibold">{t('filament.manualIn')}</dt>
          <dd className="pr:text-muted">{t('filament.manualInSteps')}</dd>
        </div>
        <div>
          <dt className="pr:mb-1 pr:font-semibold">{t('filament.manualOut')}</dt>
          <dd className="pr:text-muted">{t('filament.manualOutSteps')}</dd>
        </div>
      </dl>
      <Button variant="secondary" onPress={onHeat} data-cy="printers-filament-heat">
        <ThermometerIcon className="pr:size-4" /> {t('filament.toHeat')}
      </Button>
    </div>
  );
}

// A printer without a material changer: load and unload where it knows how, else how to do it by hand.
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { isWorking } from './canHandle';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

export function SingleSpool({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  if (view.capabilities.includes('load'))
    return (
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        <OperateButton
          operate={operate}
          name="load"
          variant="primary"
          operations={[{ action: 'load' }]}
          isDisabled={isWorking(view)}
        >
          {t('filament.load')}
        </OperateButton>
        <OperateButton operate={operate} name="unload" operations={[{ action: 'unload' }]} isDisabled={isWorking(view)}>
          {t('filament.unload')}
        </OperateButton>
      </div>
    );
  if (!view.capabilities.includes('extrude')) return null;
  return (
    <dl className="pr:flex pr:flex-col pr:gap-1 pr:text-sm" data-cy="printers-filament-manual">
      <dt className="pr:font-medium">{t('filament.manualIn')}</dt>
      <dd className="pr:mb-2 pr:text-muted">{t('filament.manualInSteps')}</dd>
      <dt className="pr:font-medium">{t('filament.manualOut')}</dt>
      <dd className="pr:text-muted">{t('filament.manualOutSteps')}</dd>
    </dl>
  );
}

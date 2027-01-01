import { useId } from 'react';
import { MIN_EXTRUDE_CELSIUS } from '../../../../shared/filament/limits';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { canHandle, isChanging, isReady } from '../../../../shared/machine/canHandle';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

/** Back and forth, the long way for filament that is put in or taken out by hand. */
const LENGTHS = [-50, -10, 10, 50];

/** Pushes filament through the nozzle or pulls it back. */
export function PushFilament({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const label = useId();
  const cold = (view.temperatures?.nozzle ?? 0) < MIN_EXTRUDE_CELSIUS;
  // With nothing else in the way, it is the drying.
  const isDrying = canHandle(view) && !isChanging(view) && !isReady(view);
  return (
    <div className="pr:flex pr:flex-col pr:gap-1.5" data-cy="printers-extrude">
      <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-x-3 pr:gap-y-1.5">
        <span id={label}>{t('machine.extrusion')}</span>
        <div
          role="group"
          aria-labelledby={label}
          className="pr:grid pr:w-full pr:grid-cols-4 pr:gap-1 pr:@lg:gap-2 pr:@lg:flex pr:@lg:w-auto"
        >
          {LENGTHS.map((millimetres) => (
            <OperateButton
              key={millimetres}
              operate={operate}
              name={`extrude-${millimetres}`}
              className="pr:min-w-0 pr:px-1 pr:text-[13px] pr:@lg:px-2.5 pr:@lg:text-sm"
              isDisabled={cold || !isReady(view)}
              operations={[{ action: 'extrude', millimetres }]}
              aria-label={t(millimetres > 0 ? 'machine.extrude' : 'machine.retract', { value: Math.abs(millimetres) })}
            >
              {`${millimetres > 0 ? '+' : '−'}${Math.abs(millimetres)} mm`}
            </OperateButton>
          ))}
        </div>
      </div>
      <p className="pr:min-h-lh pr:text-[13px] pr:text-muted">
        {isDrying ? t('machine.pushAfterDrying') : cold && t('machine.cold', { min: MIN_EXTRUDE_CELSIUS })}
      </p>
    </div>
  );
}

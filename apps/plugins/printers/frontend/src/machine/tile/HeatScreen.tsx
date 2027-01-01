// Target temperatures of nozzle and bed, for a material or by hand, and pushing filament.
import { useState } from 'react';
import { HEATERS, HEAT_PRESETS, mayHeat } from '../../../../shared/filament/limits';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { canHandle, isChanging } from '../../../../shared/machine/canHandle';
import { HeaterRow } from './HeaterRow';
import { OperateButton } from './OperateButton';
import { PushFilament } from './PushFilament';
import type { Operate } from './useOperate';

export function HeatScreen({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const [presses, setPresses] = useState(0);
  const heaters = HEATERS.filter((heater) => view.capabilities.includes(`${heater}-heat`));
  const presets = [...HEAT_PRESETS, { name: t('machine.off'), nozzle: 0, bed: 0 }];
  // The printer sets the nozzle itself during a change of filament.
  const mayChange = canHandle(view) && !isChanging(view);
  const targetOf = (heater: (typeof HEATERS)[number]) => Math.round(view.temperatures?.[`${heater}Target`] ?? 0);
  return (
    <div className="pr:flex pr:flex-col pr:gap-4 pr:text-sm" data-cy="printers-heat">
      {heaters.length > 0 && (
        <>
          <div
            role="group"
            aria-label={t('machine.presets')}
            className="pr:grid pr:grid-cols-4 pr:gap-2 pr:*:w-full pr:@lg:flex pr:@lg:*:w-auto"
          >
            {presets.map((preset, index) => (
              <OperateButton
                key={preset.name}
                operate={operate}
                name={`preset-${index}`}
                className="pr:min-w-0 pr:px-3"
                variant={heaters.every((heater) => targetOf(heater) === preset[heater]) ? 'primary' : 'secondary'}
                aria-label={
                  preset.nozzle ? `${preset.name} ${heaters.map((heater) => preset[heater]).join('/')} °C` : undefined
                }
                isDisabled={
                  !mayChange ||
                  !heaters.every((heater) => mayHeat(heater, preset[heater], view.maxTemperatures[heater]))
                }
                isNext
                // What was stepped or typed and not sent yet must not follow after it.
                onStart={() => setPresses(presses + 1)}
                operations={heaters.map((heater) => ({ action: 'temperature', heater, celsius: preset[heater] }))}
              >
                {preset.name}
              </OperateButton>
            ))}
          </div>
          {heaters.map((heater) => (
            <HeaterRow
              key={`${heater}-${presses}`}
              view={view}
              heater={heater}
              operate={operate}
              isDisabled={!mayChange}
            />
          ))}
          <p className="pr:text-[13px] pr:text-muted">
            {t(
              view.filament.problem && isChanging(view)
                ? 'card.filamentNeedsHelp'
                : isChanging(view)
                  ? 'machine.changing'
                  : canHandle(view)
                    ? 'machine.staysOn'
                    : 'machine.heatNotNow',
            )}
          </p>
        </>
      )}
      {view.capabilities.includes('extrude') && <PushFilament view={view} operate={operate} />}
    </div>
  );
}

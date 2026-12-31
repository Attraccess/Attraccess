// Target temperatures of nozzle and bed: typed, from a preset, or off.
import { useState } from 'react';
import { HEATERS, HEAT_PRESETS, heatRange, mayHeat, type Heater } from '../../../../shared/filament/limits';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { TextInput } from '../../shared/TextInput';
import { isChanging } from './canHandle';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

function HeaterInput({ view, heater, operate }: { view: MachineView; heater: Heater; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const [typed, setTyped] = useState<string | null>(null);
  const reported = view.maxTemperatures[heater];
  const now = view.temperatures?.[heater] ?? null;
  const target = Math.round(view.temperatures?.[`${heater}Target`] ?? 0);
  const value = typed ?? String(target);
  const celsius = /^\d+$/.test(value.trim()) ? Number(value) : Number.NaN;
  const name = t(`machine.${heater}`);
  return (
    <form
      className="pr:flex pr:flex-col pr:gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isChanging(view) && mayHeat(heater, celsius, reported))
          void operate.run(`heat-${heater}`, { action: 'temperature', heater, celsius });
      }}
    >
      <p className="pr:text-sm">
        <span className="pr:font-medium">{name}:</span>{' '}
        <span className="pr:text-muted" data-cy={`printers-heat-now-${heater}`}>
          {t('machine.now', {
            now: now === null ? '–' : Math.round(now),
            target: target ? `${target} °C` : t('machine.offTarget'),
          })}
        </span>
      </p>
      <div className="pr:flex pr:items-start pr:gap-2">
        <TextInput
          label={t('machine.target', { heater: name })}
          value={value}
          onChange={setTyped}
          inputMode="numeric"
          description={t('machine.targetHelp', heatRange(heater, reported))}
          dataCy={`printers-heat-${heater}`}
        />
        <div className="pr:pt-7">
          <OperateButton
            operate={operate}
            name={`heat-${heater}`}
            isDisabled={isChanging(view) || !mayHeat(heater, celsius, reported)}
            operations={[{ action: 'temperature', heater, celsius }]}
            aria-label={t('machine.setLabel', { heater: name })}
            onDone={() => setTyped(null)}
          >
            {t('machine.set')}
          </OperateButton>
        </div>
      </div>
    </form>
  );
}

export function HeatControls({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const heaters = HEATERS.filter((heater) => view.capabilities.includes(`${heater}-heat`));
  if (heaters.length === 0) return null;
  const presets = [...HEAT_PRESETS, { name: t('machine.off'), nozzle: 0, bed: 0 }];
  return (
    <section className="pr:flex pr:flex-col pr:gap-3" data-cy="printers-heat">
      <h3 className="pr:text-sm pr:font-medium">{t('machine.temperatures')}</h3>
      <div role="group" aria-label={t('machine.presets')} className="pr:flex pr:flex-wrap pr:gap-2">
        {presets.map((preset, index) => (
          <OperateButton
            key={preset.name}
            operate={operate}
            name={`preset-${index}`}
            isDisabled={
              isChanging(view) ||
              !heaters.every((heater) => mayHeat(heater, preset[heater], view.maxTemperatures[heater]))
            }
            operations={heaters.map((heater) => ({ action: 'temperature', heater, celsius: preset[heater] }))}
          >
            {preset.nozzle ? `${preset.name} ${heaters.map((heater) => preset[heater]).join('/')} °C` : preset.name}
          </OperateButton>
        ))}
      </div>
      <div className="pr:grid pr:gap-4 pr:sm:grid-cols-2">
        {heaters.map((heater) => (
          <HeaterInput key={heater} view={view} heater={heater} operate={operate} />
        ))}
      </div>
      <p className="pr:text-sm pr:text-muted">{t(isChanging(view) ? 'machine.changing' : 'machine.staysOn')}</p>
    </section>
  );
}

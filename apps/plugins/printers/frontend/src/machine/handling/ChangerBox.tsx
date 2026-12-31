// A material changer: the air in it, and drying where it can.
import { useState } from 'react';
import { DRY_CELSIUS, DRY_HOURS } from '../../../../shared/filament/limits';
import type { MachineView, MaterialChanger } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { formatDuration } from '../../shared/format';
import { TextInput } from '../../shared/TextInput';
import { isFree } from './canHandle';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

const isWithin = (text: string, min: number, max: number) =>
  /^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max;

export function ChangerBox({
  view,
  changer,
  operate,
}: {
  view: MachineView;
  changer: MaterialChanger;
  operate: Operate;
}) {
  const { t } = usePrinterTranslations();
  const { drying, humidityPercent: humidity, temperature } = changer;
  // What the spools in it ask for, as long as nobody typed something else.
  const wanted = view.materials.find((slot) => slot.changer === changer.id && slot.drying)?.drying;
  const [celsius, setCelsius] = useState<string | null>(null);
  const [hours, setHours] = useState<string | null>(null);
  const max = drying?.maxTemperature ?? DRY_CELSIUS.max;
  const shownCelsius = celsius ?? String(Math.min(wanted?.temperature ?? DRY_CELSIUS.default, max));
  const shownHours = hours ?? String(wanted?.hours ?? DRY_HOURS.default);
  const valid = isWithin(shownCelsius, DRY_CELSIUS.min, max) && isWithin(shownHours, DRY_HOURS.min, DRY_HOURS.max);
  const facts = [
    humidity !== null && t('filament.humidity', { value: Math.round(humidity) }),
    temperature !== null && `${Math.round(temperature)} °C`,
  ].filter(Boolean);
  if (!drying && facts.length === 0) return null;
  return (
    <section className="pr:flex pr:flex-col pr:gap-2" data-cy={`printers-changer-${changer.id}`}>
      <h3 className="pr:text-sm pr:font-medium">{changer.name}</h3>
      {facts.length > 0 && <p className="pr:text-sm pr:text-muted">{facts.join(' · ')}</p>}
      {drying?.active && (
        <>
          <p className="pr:text-sm" role="status">
            {drying.minutesLeft
              ? t('filament.dryingLeft', { left: formatDuration(drying.minutesLeft * 60) })
              : t('filament.drying')}
          </p>
          <div>
            <OperateButton operate={operate} name="dry-stop" operations={[{ action: 'dry-stop', changer: changer.id }]}>
              {t('filament.dryStop')}
            </OperateButton>
          </div>
        </>
      )}
      {drying && !drying.active && isFree(view) && (
        <div className="pr:flex pr:flex-wrap pr:items-start pr:gap-3">
          <div className="pr:w-40">
            <TextInput
              label={t('filament.celsius')}
              value={shownCelsius}
              onChange={setCelsius}
              inputMode="numeric"
              description={t('filament.range', { min: DRY_CELSIUS.min, max })}
              dataCy="printers-dry-celsius"
            />
          </div>
          <div className="pr:w-28">
            <TextInput
              label={t('filament.hours')}
              value={shownHours}
              onChange={setHours}
              inputMode="numeric"
              description={t('filament.range', { min: DRY_HOURS.min, max: DRY_HOURS.max })}
              dataCy="printers-dry-hours"
            />
          </div>
          <div className="pr:pt-6">
            <OperateButton
              operate={operate}
              name="dry"
              isDisabled={!valid || view.filament.operation !== null}
              operations={[
                { action: 'dry', changer: changer.id, celsius: Number(shownCelsius), hours: Number(shownHours) },
              ]}
            >
              {t('filament.dryStart')}
            </OperateButton>
          </div>
        </div>
      )}
    </section>
  );
}

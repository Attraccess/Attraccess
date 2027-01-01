// Drying the filament in a changer: how it is in there, how warm and how long.
import { useState } from 'react';
import { Description, Label, NumberField } from '@heroui/react';
import { DRY_CELSIUS, DRY_HOURS } from '../../../../shared/filament/limits';
import type { MachineView, MaterialChanger } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { formatDuration } from '../../shared/format';
import { isFree, isReady } from '../../../../shared/machine/canHandle';
import { OperateButton } from './OperateButton';
import { SubviewHeader } from './SubviewHeader';
import type { Operate } from './useOperate';

export function DryView({
  view,
  changer,
  operate,
  onClose,
}: {
  view: MachineView;
  changer: MaterialChanger;
  operate: Operate;
  onClose: () => void;
}) {
  const { t } = usePrinterTranslations();
  const { drying, humidityPercent: humidity, temperature } = changer;
  // What the spools in it ask for, as long as nobody chose something else.
  const wanted = view.materials.find((slot) => slot.changer === changer.id && slot.drying)?.drying;
  const max = drying?.maxTemperature ?? DRY_CELSIUS.max;
  const [celsius, setCelsius] = useState(
    Math.max(DRY_CELSIUS.min, Math.min(wanted?.temperature ?? DRY_CELSIUS.default, max)),
  );
  const [hours, setHours] = useState<number>(wanted?.hours ?? DRY_HOURS.default);
  const facts = [
    humidity !== null && t('filament.humidity', { value: Math.round(humidity) }),
    temperature !== null && `${Math.round(temperature)} °C`,
  ].filter(Boolean);
  const amount = (props: {
    label: string;
    value: number;
    onChange: (value: number) => void;
    range: { min: number; max: number };
    step: number;
    name: string;
  }) => (
    <NumberField
      className="pr:w-36"
      variant="secondary"
      value={props.value}
      onChange={(value) => !Number.isNaN(value) && props.onChange(value)}
      minValue={props.range.min}
      maxValue={props.range.max}
      step={props.step}
      formatOptions={{ maximumFractionDigits: 0 }}
    >
      <Label>{props.label}</Label>
      <NumberField.Group>
        <NumberField.DecrementButton />
        <NumberField.Input className="pr:text-center" data-cy={`printers-dry-${props.name}`} />
        <NumberField.IncrementButton />
      </NumberField.Group>
      <Description>{t('filament.range', { min: props.range.min, max: props.range.max })}</Description>
    </NumberField>
  );
  return (
    <div className="pr:flex pr:flex-col pr:gap-4 pr:text-sm" data-cy={`printers-changer-${changer.id}`}>
      <SubviewHeader title={t('filament.dryTitle', { name: changer.name })} onBack={onClose} />
      {facts.length > 0 && <p className="pr:text-muted">{facts.join(' · ')}</p>}
      {drying?.active ? (
        <>
          <p role="status">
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
      ) : (
        <>
          <div className="pr:flex pr:flex-wrap pr:gap-4">
            {amount({
              label: t('filament.celsius'),
              value: celsius,
              onChange: setCelsius,
              range: { min: DRY_CELSIUS.min, max },
              step: 1,
              name: 'celsius',
            })}
            {amount({
              label: t('filament.hours'),
              value: hours,
              onChange: setHours,
              range: DRY_HOURS,
              step: 1,
              name: 'hours',
            })}
          </div>
          <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-3">
            <OperateButton
              operate={operate}
              name="dry"
              variant="primary"
              isDisabled={!isFree(view) || !isReady(view)}
              operations={[{ action: 'dry', changer: changer.id, celsius, hours }]}
            >
              {t('filament.dryStart')}
            </OperateButton>
            {!isFree(view) && <span className="pr:text-muted">{t('filament.dryNotNow')}</span>}
          </div>
        </>
      )}
    </div>
  );
}

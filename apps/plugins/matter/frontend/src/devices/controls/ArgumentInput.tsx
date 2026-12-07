import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { Description, Input, Label, Radio, RadioGroup, Slider, TextField } from '@heroui/react';
import { useMatterTranslations } from '../../i18n';
import { UNIT_SYMBOL } from '../unitSymbol';
import { numberOf, type ArgumentField, type InputValue } from './argumentFields';

const SLIDER_KINDS = new Set(['slider', 'position', 'colorTemperature']);

/**
 * One argument of a command, drawn by its control kind: a slider with its exact number (`slider`, `position`,
 * `colorTemperature`), a number (`number`, `duration`), choices side by side (`modeSelect`) or a switch (`toggle`).
 * The number field is a plain text field: a NumberField commits on blur, so the first press on Send would be lost.
 */
export function ArgumentInput({
  field,
  value,
  isDisabled,
  onChange,
  dataCy,
}: Readonly<{
  field: ArgumentField;
  value: InputValue | undefined;
  isDisabled: boolean;
  onChange: (value: InputValue) => void;
  dataCy: string;
}>) {
  const { t } = useMatterTranslations();
  const { argument, kind, min, max, step } = field;
  const unit = argument.unit ? (argument.unit === '%' ? '%' : UNIT_SYMBOL[argument.unit]) : '';
  const label = unit ? `${t(argument.labelKey)} (${unit})` : t(argument.labelKey);

  if (kind === 'toggle') {
    return (
      <LabeledSwitch isSelected={value === true} isDisabled={isDisabled} onChange={onChange} data-cy={dataCy}>
        {label}
      </LabeledSwitch>
    );
  }

  if (field.options) {
    return (
      <RadioGroup
        orientation="horizontal"
        isDisabled={isDisabled}
        value={value === undefined || value === '' ? null : String(value)}
        onChange={(key) => onChange(Number(key))}
        data-cy={dataCy}
      >
        <Label>{label}</Label>
        <div className="mt:flex mt:flex-wrap mt:gap-x-4 mt:gap-y-2">
          {field.options.map((option) => (
            <Radio key={option.value} value={String(option.value)}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(option.labelKey)}</Label>
              </Radio.Content>
            </Radio>
          ))}
        </div>
      </RadioGroup>
    );
  }

  const number = numberOf(value);
  const hint = [
    min !== null && max !== null ? t('devices.commands.range', { min, max }) : null,
    argument.required ? null : t('devices.commands.optional'),
  ]
    .filter((part) => part !== null)
    .join(' · ');
  return (
    <div className="mt:flex mt:min-w-48 mt:flex-col mt:gap-1" data-cy={dataCy} data-kind={kind}>
      <TextField
        type="number"
        value={typeof value === 'string' ? value : ''}
        onChange={onChange}
        isDisabled={isDisabled}
      >
        <Label>{label}</Label>
        <Input min={min ?? undefined} max={max ?? undefined} step={step} inputMode="decimal" />
        {hint && <Description>{hint}</Description>}
      </TextField>
      {SLIDER_KINDS.has(kind) && min !== null && max !== null && (
        <Slider
          aria-label={label}
          minValue={min}
          maxValue={max}
          step={step}
          isDisabled={isDisabled}
          value={Math.min(max, Math.max(min, number !== null && Number.isFinite(number) ? number : min))}
          onChange={(next) => onChange(String(Array.isArray(next) ? next[0] : next))}
        >
          <Slider.Track>
            <Slider.Fill />
            <Slider.Thumb aria-label={label} />
          </Slider.Track>
        </Slider>
      )}
    </div>
  );
}

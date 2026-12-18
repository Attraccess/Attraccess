import type { DeviceArgumentDto } from '@attraccess/react-query-client';
import { LabeledSwitch, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { Description, Input, Label, Slider, TextArea, TextField } from '@heroui/react';
import { Select } from '../../../../components/select/index';

export type ArgumentValue = number | boolean | string;

interface ArgumentFieldProps {
  argument: DeviceArgumentDto;
  value: ArgumentValue | undefined;
  onChange: (value: ArgumentValue | undefined) => void;
  isInvalid?: boolean;
}

/** One argument of an action, as the control its type and kind ask for. */
export function ArgumentField({ argument, value, onChange, isInvalid }: Readonly<ArgumentFieldProps>) {
  const language = useTranslationState((state) => state.language);
  const label = `${argument.name[language]}${argument.unit ? ` (${argument.unit})` : ''}`;
  const hint = argument.description?.[language];
  const dataCy = `device-argument-${argument.key}`;

  if (argument.type === 'boolean') {
    return (
      <LabeledSwitch isSelected={value === true} onChange={onChange} data-cy={dataCy}>
        {label}
      </LabeledSwitch>
    );
  }
  if (argument.type === 'choice') {
    return (
      <Select
        variant="secondary"
        label={label}
        description={hint}
        value={value === undefined ? undefined : String(value)}
        onChange={onChange}
        isRequired={argument.required}
        isInvalid={isInvalid}
        items={(argument.options ?? []).map((option) => ({ key: option.value, label: option.name[language] }))}
        data-cy={dataCy}
      />
    );
  }
  if (argument.type === 'number' && argument.control && argument.min !== undefined && argument.max !== undefined) {
    const current = typeof value === 'number' ? value : (argument.min ?? 0);
    return (
      <Slider
        minValue={argument.min}
        maxValue={argument.max}
        step={argument.step ?? 1}
        value={current}
        onChange={(next) => onChange(Array.isArray(next) ? next[0] : next)}
        data-cy={dataCy}
      >
        <Label>{label}</Label>
        <Slider.Output>{current}</Slider.Output>
        <Slider.Track>
          <Slider.Fill />
          <Slider.Thumb aria-label={label} />
        </Slider.Track>
        {hint && <Description>{hint}</Description>}
      </Slider>
    );
  }
  if (argument.type === 'number' || argument.type === 'duration') {
    return (
      <TextField
        variant="secondary"
        type="number"
        value={value === undefined ? '' : String(value)}
        onChange={(text) => onChange(text === '' ? undefined : Number(text))}
        isRequired={argument.required}
        isInvalid={isInvalid}
        data-cy={dataCy}
      >
        <Label>{label}</Label>
        <Input variant="secondary" min={argument.min} max={argument.max} step={argument.step} />
        {hint && <Description>{hint}</Description>}
      </TextField>
    );
  }
  if (argument.type === 'color') {
    return (
      <TextField
        variant="secondary"
        value={typeof value === 'string' ? value : '#ffffff'}
        onChange={onChange}
        isRequired={argument.required}
        isInvalid={isInvalid}
        data-cy={dataCy}
      >
        <Label>{label}</Label>
        <Input variant="secondary" type="color" className="h-10 w-20 p-1" />
        {hint && <Description>{hint}</Description>}
      </TextField>
    );
  }
  return (
    <TextField
      variant="secondary"
      value={typeof value === 'string' ? value : ''}
      onChange={(text) => onChange(text === '' ? undefined : text)}
      isRequired={argument.required}
      isInvalid={isInvalid}
      data-cy={dataCy}
    >
      <Label>{label}</Label>
      {argument.multiline ? (
        <TextArea variant="secondary" rows={3} />
      ) : (
        <Input variant="secondary" autoComplete="off" />
      )}
      {hint && <Description>{hint}</Description>}
    </TextField>
  );
}

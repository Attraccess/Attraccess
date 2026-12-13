import type { CustomDeviceTemplate } from '@attraccess/application-models';
import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { Select } from '../../../components/select';
import { ServerSelect } from './ServerSelect';
import { useStartTranslations } from './useStartTranslations';

interface TemplateInputFieldProps {
  input: CustomDeviceTemplate['inputs'][number];
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
  isMissing: boolean;
}

/** One question of a template, such as the topic of a plug. */
export function TemplateInputField({ input, value, onChange, isMissing }: Readonly<TemplateInputFieldProps>) {
  const { t, language } = useStartTranslations();
  const label = input.name[language];
  const description = input.description?.[language];
  const errorMessage = isMissing ? t('template.missing') : undefined;

  if (input.type === 'boolean') {
    return (
      <div>
        <LabeledSwitch isSelected={value === true} onChange={onChange}>
          {label}
        </LabeledSwitch>
        {description && <p className="mt-1 text-xs text-muted">{description}</p>}
      </div>
    );
  }
  if (input.type === 'server') {
    return (
      <ServerSelect
        label={label}
        value={value === undefined ? undefined : String(value)}
        onChange={onChange}
        errorMessage={errorMessage}
      />
    );
  }
  if (input.type === 'choice') {
    return (
      <Select
        label={label}
        description={description}
        value={value === undefined ? undefined : String(value)}
        items={(input.options ?? []).map((option) => ({ key: option.value, label: option.name[language] }))}
        onChange={onChange}
        isRequired={input.required}
        isInvalid={isMissing}
        errorMessage={errorMessage}
      />
    );
  }
  return (
    <TextField
      value={String(value ?? '')}
      onChange={onChange}
      isRequired={input.required}
      isInvalid={isMissing}
      validationBehavior="aria"
    >
      <Label>{label}</Label>
      <Input autoComplete="off" spellCheck={false} data-cy={`device-template-${input.key}`} />
      {description && <Description>{description}</Description>}
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
    </TextField>
  );
}

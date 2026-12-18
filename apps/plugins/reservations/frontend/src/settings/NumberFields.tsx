import { Description, Fieldset } from '@heroui/react';
import type { ReactNode } from 'react';
import { useReservationsTranslations } from '../i18n';
import type { ResourceSettingsValues } from '../lib/types';
import { INTEGER_RANGES } from '../lib/validation';
import { NumberInput } from '../shared/NumberInput';

export type NumericField = keyof typeof INTEGER_RANGES;

interface Props<F extends NumericField> {
  fields: readonly F[];
  values: ResourceSettingsValues;
  errors: Record<string, string>;
  onChange: (field: F, value: number) => void;
  /** Shown above the fields. */
  note?: ReactNode;
}

/** A grid of the plugin's whole-number settings with range hints and validation messages. */
export function NumberFields<F extends NumericField>({ fields, values, errors, onChange, note }: Readonly<Props<F>>) {
  const { t } = useReservationsTranslations();
  return (
    <Fieldset className="rv:min-w-0">
      {note && <Description>{note}</Description>}
      <div className="rv:grid rv:gap-4 rv:sm:grid-cols-2">
        {fields.map((field) => {
          const [min, max] = INTEGER_RANGES[field];
          const message = errors[field];
          return (
            <NumberInput
              key={field}
              label={t(`settings.fields.${field}`)}
              value={values[field]}
              onChange={(value) => onChange(field, value)}
              min={min}
              max={max}
              description={t(`settings.hints.${field}`, { min, max })}
              errorMessage={
                message ? t(`settings.validation.${message}`, { min, max, step: values.timeStepMinutes }) : undefined
              }
              data-cy={`reservations-setting-${field}`}
            />
          );
        })}
      </div>
    </Fieldset>
  );
}

// The fields a brand needs to be reached, as the driver describes them.
import { PasswordInput } from '@attraccess/plugins-frontend-ui';
import type { DriverSetup, FieldKey, PrinterInput } from '../api';
import { usePrinterTranslations } from '../i18n';
import { localized } from './format';
import { TextInput } from './TextInput';

export type FieldValues = Partial<Record<FieldKey, string>>;

/** What the API takes; empty secrets are left out so stored ones stay. */
export function toInput(driver: DriverSetup, values: FieldValues): PrinterInput {
  const input: PrinterInput = { driver: driver.id };
  for (const field of driver.setup) {
    const value = values[field.key]?.trim() ?? '';
    if (field.key === 'port') input.port = value ? Number(value) : null;
    else if (value || !field.secret) input[field.key] = value;
  }
  return input;
}

export function missingFields(driver: DriverSetup, values: FieldValues, stored: string[] = []): boolean {
  return driver.setup.some((field) => field.required && !values[field.key]?.trim() && !stored.includes(field.key));
}

export function PrinterFields({
  driver,
  values,
  onChange,
  storedSecrets = [],
  isDisabled,
}: {
  driver: DriverSetup;
  values: FieldValues;
  onChange: (values: FieldValues) => void;
  /** Secrets that are stored already: an empty field keeps them. */
  storedSecrets?: string[];
  isDisabled?: boolean;
}) {
  const { t, language } = usePrinterTranslations();
  return (
    <>
      {driver.setup.map((field) => {
        const kept = storedSecrets.includes(field.key);
        const help = kept ? t('fields.kept') : localized(field.help, language) || undefined;
        const value = values[field.key] ?? '';
        const set = (next: string) => onChange({ ...values, [field.key]: next });
        const label = localized(field.label, language);
        if (field.type === 'password')
          return (
            <PasswordInput
              key={field.key}
              label={label}
              value={value}
              onChange={set}
              description={help}
              isRequired={field.required && !kept}
              isDisabled={isDisabled}
              autoComplete="new-password"
              data-cy={`printers-field-${field.key}`}
            />
          );
        return (
          <TextInput
            key={field.key}
            label={label}
            value={value}
            onChange={set}
            type={field.type}
            description={help}
            required={field.required}
            isDisabled={isDisabled}
            dataCy={`printers-field-${field.key}`}
          />
        );
      })}
    </>
  );
}

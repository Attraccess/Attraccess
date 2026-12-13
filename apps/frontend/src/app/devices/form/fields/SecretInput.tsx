import { PasswordInput } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { useDeviceForm } from '../DeviceFormContext';
import { useFormTranslations } from '../useFormTranslations';

interface SecretInputProps {
  path: string;
  label: string;
  /** Null: nothing was entered, the server keeps what it has. */
  value: string | null;
  isStored: boolean;
  onChange: (value: string | null) => void;
}

/** A password, token or secret header value. What is stored never comes back; it can only be replaced. */
export function SecretInput({ path, label, value, isStored, onChange }: Readonly<SecretInputProps>) {
  const { t } = useFormTranslations();
  const { issueAt, clearIssue } = useDeviceForm();
  const issue = issueAt(path);

  // With an issue the stored one is of no use any more, so the field opens by itself.
  if (isStored && value === null && issue === undefined) {
    return (
      <div className="flex min-w-0 flex-col gap-1" data-cy={`device-field-${path}-stored`}>
        <span className="text-sm font-medium">{label}</span>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {t('secret.stored')}
          <Button size="sm" variant="secondary" onPress={() => onChange('')}>
            {t('secret.replace')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1">
      <PasswordInput
        fullWidth
        label={label}
        autoComplete="new-password"
        ignorePasswordManagers
        value={value ?? ''}
        isInvalid={issue !== undefined}
        validationBehavior="aria"
        errorMessage={issue}
        onChange={(next) => {
          clearIssue(path);
          onChange(next);
        }}
        data-cy={`device-field-${path}`}
      />
      {isStored && value !== null && (
        <Button size="sm" variant="ghost" onPress={() => onChange(null)}>
          {t('secret.keep')}
        </Button>
      )}
    </div>
  );
}

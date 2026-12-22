import { PasswordInput } from '@attraccess/plugins-frontend-ui';
import { Checkbox, Description, Input, Label, TextField } from '@heroui/react';
import { FormCard } from './FormCard';
import type { MqttServerFormValues } from './serverForm';
import { useEditorTranslations } from './useEditorTranslations';

interface LoginCardProps {
  values: MqttServerFormValues;
  onChange: (patch: Partial<MqttServerFormValues>) => void;
  dataCyPrefix: string;
  /** Edit only: the server has a saved password. Leaving the field empty keeps it. */
  hasSavedPassword?: boolean;
  clearPassword?: boolean;
  onClearPasswordChange?: (clear: boolean) => void;
}

/** Username and password. Shared by the edit page and the create wizard. */
export function LoginCard({
  values,
  onChange,
  dataCyPrefix,
  hasSavedPassword = false,
  clearPassword = false,
  onClearPasswordChange,
}: Readonly<LoginCardProps>) {
  const { t } = useEditorTranslations();

  return (
    <FormCard title={t('sections.login')} data-cy={`${dataCyPrefix}-login-card`}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
        <TextField value={values.username ?? ''} onChange={(username) => onChange({ username })}>
          <Label>{t('fields.username')}</Label>
          <Input
            name="username"
            placeholder={t('fields.usernamePlaceholder')}
            autoComplete="off"
            data-cy={`${dataCyPrefix}-username-input`}
          />
        </TextField>

        <PasswordInput
          label={t(hasSavedPassword ? 'fields.newPassword' : 'fields.password')}
          description={hasSavedPassword ? t('fields.passwordSaved') : undefined}
          isDisabled={clearPassword}
          name="password"
          placeholder={t(hasSavedPassword ? 'fields.newPasswordPlaceholder' : 'fields.passwordPlaceholder')}
          value={values.password ?? ''}
          onChange={(password: string) => onChange({ password })}
          data-cy={`${dataCyPrefix}-password-input`}
          autoComplete="off"
        />
      </div>

      {hasSavedPassword && onClearPasswordChange && (
        <Checkbox
          isSelected={clearPassword}
          onChange={(selected) => {
            onClearPasswordChange(selected);
            if (selected) onChange({ password: '' });
          }}
          data-cy={`${dataCyPrefix}-clear-password-checkbox`}
        >
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {t('fields.clearPassword')}
          </Checkbox.Content>
          <Description>{t('fields.clearPasswordDescription')}</Description>
        </Checkbox>
      )}
    </FormCard>
  );
}

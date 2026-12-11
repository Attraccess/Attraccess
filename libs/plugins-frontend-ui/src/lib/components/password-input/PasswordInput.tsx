import React, { useState } from 'react';
import { TextFieldProps, TextField, Label, InputGroup, Description, FieldError } from '@heroui/react';
import { Button, Tooltip } from '@heroui/react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslations } from '../../i18n';
import en from './PasswordInput.en.json';
import de from './PasswordInput.de.json';

/** The attributes the common password managers (1Password, LastPass, Bitwarden, Dashlane) honour to leave a field alone. */
const PASSWORD_MANAGER_IGNORE = {
  spellCheck: false,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-bwignore': true,
  'data-form-type': 'other',
} as const;

export interface PasswordInputProps extends Omit<TextFieldProps, 'type' | 'children'> {
  label?: React.ReactNode;
  description?: React.ReactNode;
  errorMessage?: React.ReactNode;
  autoComplete: string;
  onValueChange?: (value: string) => void;
  id?: string;
  name?: string;
  required?: boolean;
  placeholder?: string;
  'data-cy'?: string;
  /** `data-cy` of the show/hide button. */
  toggleDataCy?: string;
  /**
   * Keeps password managers from offering or saving the value, for a secret that is not a login of this app (such as
   * the password of a Wi-Fi network a device joins).
   */
  ignorePasswordManagers?: boolean;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  label,
  description,
  errorMessage,
  onValueChange,
  onChange,
  id,
  name,
  required,
  placeholder,
  autoComplete,
  'data-cy': dataCy,
  toggleDataCy = 'password-input-toggle-button',
  ignorePasswordManagers = false,
  ...fieldProps
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const { t } = useTranslations({ en, de });

  const handleChange = (v: string) => {
    onChange?.(v);
    onValueChange?.(v);
  };

  return (
    <TextField {...fieldProps} onChange={handleChange}>
      {label && <Label>{label}</Label>}
      <InputGroup>
        <InputGroup.Input
          type={showPassword ? 'text' : 'password'}
          id={id}
          name={name}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          data-cy={dataCy}
          {...(ignorePasswordManagers ? PASSWORD_MANAGER_IGNORE : {})}
        />
        <InputGroup.Suffix>
          {/* The button is the tooltip's trigger itself: a Tooltip.Trigger around it would be a second tab stop. */}
          <Tooltip>
            <Button
              variant="ghost"
              isIconOnly
              onPress={() => setShowPassword((v) => !v)}
              // A toggle button keeps one name and reports its state through aria-pressed (WAI-ARIA APG, Button):
              // a name that changed with it would read "Hide password, pressed".
              aria-label={t('showPassword')}
              aria-pressed={showPassword}
              data-cy={toggleDataCy}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </Button>
            <Tooltip.Content>{showPassword ? t('hidePassword') : t('showPassword')}</Tooltip.Content>
          </Tooltip>
        </InputGroup.Suffix>
      </InputGroup>
      {description && <Description>{description}</Description>}
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
    </TextField>
  );
};

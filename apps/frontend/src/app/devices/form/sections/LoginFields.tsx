import { SecretInput } from '../fields/SecretInput';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import type { DraftLogin } from '../model/httpDraft';
import { useFormTranslations } from '../useFormTranslations';

interface LoginFieldsProps {
  path: string;
  login: DraftLogin;
  onChange: (login: DraftLogin) => void;
}

export function LoginFields({ path, login, onChange }: Readonly<LoginFieldsProps>) {
  const { t } = useFormTranslations();
  const { type, username, password, token, isPasswordStored, isTokenStored } = login;
  return (
    <div className="grid items-start gap-4 sm:grid-cols-3">
      <SelectInput
        path={`${path}.type`}
        label={t('connections.login')}
        value={type}
        items={(['none', 'basic', 'bearer'] as const).map((key) => ({
          key,
          label: t(`connections.loginTypes.${key}`),
        }))}
        onChange={(next) => onChange({ ...login, type: next })}
      />
      {type === 'basic' && (
        <>
          <TextInput
            path={`${path}.username`}
            label={t('connections.username')}
            value={username}
            onChange={(next) => onChange({ ...login, username: next })}
          />
          <SecretInput
            path={`${path}.password`}
            label={t('connections.password')}
            value={password}
            isStored={isPasswordStored}
            onChange={(next) => onChange({ ...login, password: next })}
          />
        </>
      )}
      {type === 'bearer' && (
        <SecretInput
          path={`${path}.token`}
          label={t('connections.token')}
          value={token}
          isStored={isTokenStored}
          onChange={(next) => onChange({ ...login, token: next })}
        />
      )}
    </div>
  );
}

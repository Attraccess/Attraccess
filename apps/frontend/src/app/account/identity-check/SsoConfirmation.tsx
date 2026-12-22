import { LogInIcon } from 'lucide-react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { SelfIdentityCheckProviderDto } from '@attraccess/react-query-client';
import { getBaseUrl } from '../../../api';
import { type AccountSection, accountSectionPath } from '../accountSections';
import de from './de.json';
import en from './en.json';

interface SsoConfirmationProps {
  provider: SelfIdentityCheckProviderDto;
  isConfirmed: boolean;
  /** The part of the account page to come back to. */
  section: AccountSection;
}

/** Sends the user to their sign-in provider and back; the server remembers the confirmation. */
export function SsoConfirmation({ provider, isConfirmed, section }: Readonly<SsoConfirmationProps>) {
  const { t } = useTranslations({ en, de });

  if (isConfirmed) return <p className="text-sm">{t('sso.confirmed')}</p>;

  const confirm = () => {
    const redirectTo = new URL(accountSectionPath(section), window.location.href).toString();
    const query = new URLSearchParams({ redirectTo, purpose: 'identity-check' });
    window.location.assign(`${getBaseUrl()}/api/auth/sso/${provider.type}/${provider.id}/login?${query}`);
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-muted">{t('sso.hint')}</p>
      <Button variant="secondary" onPress={confirm} data-cy="identity-check-sso-button">
        <LogInIcon size={16} />
        {t('sso.button', { provider: provider.name })}
      </Button>
    </div>
  );
}

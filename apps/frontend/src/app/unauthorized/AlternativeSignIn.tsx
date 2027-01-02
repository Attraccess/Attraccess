import { Separator } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetAllSsoProviders } from '@attraccess/react-query-client';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { PasskeyLogin } from './passkeyLogin';
import { SSOLogin } from './ssoLogin';
import en from './alternativeSignIn.en.json';
import de from './alternativeSignIn.de.json';

interface AlternativeSignInProps {
  withPasskey?: boolean;
  /** Where SSO comes back to; the current page when not given. */
  redirectTo?: string;
}

/** The other ways to sign in, set off by "or". Nothing at all when there is none. */
export function AlternativeSignIn({ withPasskey, redirectTo }: Readonly<AlternativeSignInProps>) {
  const { t } = useTranslations({ en, de });
  const { data: providers } = useGetAllSsoProviders();
  const offersPasskey = !!withPasskey && browserSupportsWebAuthn();

  if (!providers?.length && !offersPasskey) return null;

  return (
    <div className="space-y-3" data-cy="alternative-sign-in">
      <div className="flex items-center gap-3">
        <Separator className="flex-1" />
        <span className="text-sm text-muted">{t('or')}</span>
        <Separator className="flex-1" />
      </div>
      <SSOLogin providers={providers ?? []} redirectTo={redirectTo} />
      {offersPasskey && <PasskeyLogin />}
    </div>
  );
}

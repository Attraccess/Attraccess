import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { buttonVariants } from '@heroui/react';
import de from './ssoLogin.de.json';
import en from './ssoLogin.en.json';
import { useGetAllSsoProviders, SsoProvider } from '@attraccess/react-query-client';
import { useCallbackURL } from './use-sso-callback-url';

interface SSOLoginButtonProps {
  provider: SsoProvider;
  redirectTo?: string;
}

function SSOLoginButton(props: Readonly<SSOLoginButtonProps>) {
  const { t } = useTranslations({
    de,
    en,
  });
  const { provider, redirectTo } = props;

  const loginHref = useCallbackURL(provider.id, provider.type, redirectTo);

  // One link that looks like a button: one Tab stop. Long names wrap, and a very long word breaks.
  return (
    <a
      href={loginHref}
      target="_self"
      className={buttonVariants({
        variant: 'secondary',
        fullWidth: true,
        className: 'h-auto min-h-10 min-w-0 whitespace-normal py-2 text-center wrap-anywhere md:min-h-9',
      })}
      data-cy={`sso-login-button-${provider.name}`}
    >
      {t('loginWith', { provider: provider.name })}
    </a>
  );
}

export function SSOLogin({ redirectTo }: Readonly<{ redirectTo?: string }>) {
  const { data: providers } = useGetAllSsoProviders();

  return (providers ?? []).map((provider) => (
    <SSOLoginButton key={provider.id} provider={provider} redirectTo={redirectTo} />
  ));
}

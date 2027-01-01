import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { buttonVariants } from '@heroui/react';
import de from './ssoLogin.de.json';
import en from './ssoLogin.en.json';
import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useGetAllSsoProviders, SsoProvider } from '@attraccess/react-query-client';
import { SSOLinkingRequiredModal } from './ssoLinkingRequiredModal';
import { useCallbackURL } from './use-sso-callback-url';

interface SSOLoginButtonProps {
  provider: SsoProvider;
}

function SSOLoginButton(props: Readonly<SSOLoginButtonProps>) {
  const { t } = useTranslations({
    de,
    en,
  });
  const { provider } = props;

  const loginHref = useCallbackURL(provider.id, provider.type);

  // One link that looks like a button: one Tab stop. Long names wrap, and a very long word breaks.
  return (
    <a
      href={loginHref}
      target="_self"
      className={buttonVariants({
        fullWidth: true,
        className: 'h-auto min-h-10 min-w-0 whitespace-normal py-2 text-center wrap-anywhere md:h-auto md:min-h-9',
      })}
      data-cy={`sso-login-button-${provider.name}`}
    >
      {t('loginWith', { provider: provider.name })}
    </a>
  );
}

export function SSOLogin() {
  const { isLoading, data: providers } = useGetAllSsoProviders();
  const location = useLocation();

  const query = useMemo(() => {
    return new URLSearchParams(location.search);
  }, [location]);

  const ssoLinkingIsRequired = useMemo(() => {
    return query.get('accountLinking') === 'required';
  }, [query]);

  if (providers?.length === 0 || isLoading) {
    return null;
  }

  if ((providers ?? []).length === 0) {
    return null;
  }

  return (
    <>
      <SSOLinkingRequiredModal show={ssoLinkingIsRequired} />
      {providers?.map((provider) => (
        <SSOLoginButton key={provider.id} provider={provider} />
      ))}
    </>
  );
}

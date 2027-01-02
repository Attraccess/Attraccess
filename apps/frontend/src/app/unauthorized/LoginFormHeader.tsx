import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

/** The one heading of the sign-in page; in the two-factor step it says so, and who is signing in. */
export function LoginFormHeader({ signingInAs }: Readonly<{ signingInAs?: string }>) {
  const { t } = useTranslations({ en, de });

  if (signingInAs === undefined) return <h1 className="text-3xl font-bold">{t('title')}</h1>;

  return (
    <div className="space-y-2">
      <h1 className="text-3xl font-bold">{t('twoFactorTitle')}</h1>
      <p className="text-muted">
        {t('signingInAs')} <strong className="wrap-anywhere">{signingInAs}</strong>
      </p>
    </div>
  );
}

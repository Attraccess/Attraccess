import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { buttonVariants } from '@heroui/styles';
import { MailIcon } from 'lucide-react';
import { licenseRequestMailto, type LicenseRequestDetails } from './licenseRequestMailto';
import en from './en.json';
import de from './de.json';

interface LicenseRequestMailLinkProps extends LicenseRequestDetails {
  size?: 'sm' | 'md';
}

/** Opens the mail program with a license request; used in the setup wizard and in the banner. */
export function LicenseRequestMailLink({ size = 'md', ...details }: Readonly<LicenseRequestMailLinkProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <a
      href={licenseRequestMailto(t, details)}
      className={`${buttonVariants({ variant: 'primary', size })} inline-flex items-center gap-2`}
      data-cy="license-request-mail"
    >
      <MailIcon size={16} className={size === 'sm' ? 'max-sm:hidden' : undefined} aria-hidden />
      {t('writeEmail')}
    </a>
  );
}

import { Link } from 'react-router-dom';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { type AccountSection, accountSectionPath } from '../../../../account/accountSections';
import de from './de.json';
import en from './en.json';

interface OwnAccountLinkProps {
  section: Extract<AccountSection, 'profile' | 'password'>;
}

/** Shown on your own user page instead of the administrator form: this change needs your account page. */
export function OwnAccountLink({ section }: Readonly<OwnAccountLinkProps>) {
  const { t } = useTranslations({ en, de });

  return (
    <div className="flex flex-col items-start gap-1 text-sm">
      <p className="text-muted">{t(`${section}.hint`)}</p>
      <Link to={accountSectionPath(section)} className="link" data-cy={`own-account-link-${section}`}>
        {t(`${section}.link`)}
      </Link>
    </div>
  );
}

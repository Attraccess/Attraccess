import type { ReactNode } from 'react';
import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';

interface NoIntroductionsNoticeProps {
  name: string;
  /** Whether the user is introducer or maintainer of a resource: they get in without an introduction. */
  isStaff: boolean;
  /** Only for a viewer who may grant. */
  grantButton: ReactNode;
}

/** Says what a user without any introduction can use, and how to change that. */
export function NoIntroductionsNotice({ name, isStaff, grantButton }: Readonly<NoIntroductionsNoticeProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <StatusAlert status="default" title={t('empty.title')} data-cy="user-access-empty">
      <span className="flex flex-col items-start gap-2">
        <span>
          {t(isStaff ? 'empty.staffDescription' : 'empty.description', { name })}
          {grantButton ? ` ${t('empty.hint')}` : null}
        </span>
        {grantButton}
      </span>
    </StatusAlert>
  );
}

import { ReactNode } from 'react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { LinkPageHeading } from './LinkPageHeading';
import { SignInButton } from './SignInButton';
import en from './en.json';
import de from './de.json';

interface DeadLinkAction {
  label: string;
  to: string;
}

interface DeadLinkNoticeProps {
  /** What the visitor of this particular page can do now. */
  advice: string;
  /** The main thing to do, in place of signing in. */
  primaryAction?: DeadLinkAction;
  secondaryAction?: DeadLinkAction;
  children?: ReactNode;
}

/** The common "this link no longer works" display of the pages behind email links. */
export function DeadLinkNotice({ advice, primaryAction, secondaryAction, children }: Readonly<DeadLinkNoticeProps>) {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();

  return (
    <div className="flex flex-col gap-4" data-cy="dead-link-notice">
      <LinkPageHeading>{t('deadLink.title')}</LinkPageHeading>
      <p>{t('deadLink.explanation')}</p>
      <p>{advice}</p>
      {children}
      <div className="flex flex-col gap-2">
        {primaryAction && (
          <Button variant="primary" className="w-full" onPress={() => navigate(primaryAction.to)}>
            {primaryAction.label}
          </Button>
        )}
        <SignInButton variant={primaryAction ? 'outline' : 'primary'} data-cy="dead-link-sign-in-button" />
        {secondaryAction && (
          <Button variant="outline" className="w-full" onPress={() => navigate(secondaryAction.to)}>
            {secondaryAction.label}
          </Button>
        )}
      </div>
    </div>
  );
}

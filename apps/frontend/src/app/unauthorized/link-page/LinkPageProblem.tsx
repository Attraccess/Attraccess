import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { LinkPageHeading } from './LinkPageHeading';
import { LinkProblemAlert } from './LinkProblemAlert';
import { SignInButton } from './SignInButton';
import en from './en.json';
import de from './de.json';

interface LinkPageProblemProps {
  title: string;
  error: Error;
  onRetry: () => void;
}

/** A page behind an email link that could not do its work yet, with a way to try the same link again. */
export function LinkPageProblem({ title, error, onRetry }: Readonly<LinkPageProblemProps>) {
  const { t } = useTranslations({ en, de });

  return (
    <div className="flex flex-col gap-4" data-cy="link-page-problem">
      <LinkPageHeading>{title}</LinkPageHeading>
      <LinkProblemAlert error={error} />
      <div className="flex flex-col gap-2">
        <Button variant="primary" className="w-full" onPress={onRetry} data-cy="link-page-retry-button">
          {t('problem.tryAgain')}
        </Button>
        <SignInButton variant="outline" />
      </div>
    </div>
  );
}

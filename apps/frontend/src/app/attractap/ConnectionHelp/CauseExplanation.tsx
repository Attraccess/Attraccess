import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from '@heroui/react';
import { installedDocsPath } from '../../../utils/docsLinks';
import type { HelpCause } from './helpCauses';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

interface CauseExplanationProps {
  cause: HelpCause;
  /** The place in a list of causes of which only one is true. */
  number?: number;
}

/** One cause in plain language: what is wrong, what to do in order, and the matching section of the documentation. */
export function CauseExplanation({ cause, number }: Readonly<CauseExplanationProps>) {
  const { t, language } = useConnectionHelpTranslations();
  const title = t(`causes.${cause}.title`);
  return (
    <section className="flex flex-col gap-3" data-cy={`connection-help-cause-${cause}`}>
      <StatusAlert
        status={number ? 'warning' : 'danger'}
        title={number ? t('result.possible', { number, title }) : title}
      >
        {t(`causes.${cause}.text`)}
      </StatusAlert>
      <ol className="list-decimal space-y-2 ps-6">
        {t(`causes.${cause}.steps`)
          .split('\n')
          .map((step) => (
            <li key={step}>{step}</li>
          ))}
      </ol>
      <Link
        href={`${installedDocsPath('attractap/connection-help', language)}?id=${cause}`}
        target="_blank"
        rel="noreferrer"
        className="self-start"
      >
        {t('actions.learnMore')}
        <Link.Icon />
      </Link>
    </section>
  );
}

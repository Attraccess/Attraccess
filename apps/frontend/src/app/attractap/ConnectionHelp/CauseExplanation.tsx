import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from '@heroui/react';
import { installedDocsPath } from '../../../utils/docsLinks';
import type { HelpCause } from './helpCauses';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

/** One cause in plain language: what is wrong, what to do in order, and the matching section of the documentation. */
export function CauseExplanation({ cause }: Readonly<{ cause: HelpCause }>) {
  const { t, language } = useConnectionHelpTranslations();
  return (
    <section className="flex flex-col gap-3" data-cy={`connection-help-cause-${cause}`}>
      <StatusAlert status="danger" title={t(`causes.${cause}.title`)}>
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

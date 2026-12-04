import { HelpPopover } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import type { GlossaryTerm } from './glossaryTerms';

/** The "?" button that opens the longer glossary detail of a Matter term. Visible help stays next to it. */
export function MatterTerm({ term }: Readonly<{ term: GlossaryTerm }>) {
  const { t } = useMatterTranslations();
  return (
    <HelpPopover
      label={t(`glossary.${term}.question`)}
      title={t(`glossary.${term}.name`)}
      data-cy={`matter-term-${term}`}
    >
      {t(`glossary.${term}.more`)}
    </HelpPopover>
  );
}

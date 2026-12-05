import { useMatterTranslations } from '../i18n';
import type { GlossaryTerm } from './glossaryTerms';
import { MatterTerm } from './MatterTerm';

/**
 * The visible one-sentence meaning of a Matter term, followed by its "?" detail button. A `span` shown as a block, so it
 * fits into paragraphs and alerts alike.
 */
export function TermExplanation({ term, className }: Readonly<{ term: GlossaryTerm; className?: string }>) {
  const { t } = useMatterTranslations();
  return (
    <span
      className={['mt:block mt:text-sm', className].filter(Boolean).join(' ')}
      data-cy={`matter-term-${term}-short`}
    >
      {t(`glossary.${term}.short`)} <MatterTerm term={term} />
    </span>
  );
}

import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Chip, cn } from '@heroui/react';
import { TriangleAlertIcon } from 'lucide-react';
import { attentionTone } from '../model/attention';
import { ATTENTION_DRAWER_KEY } from '../model/types';
import { useOverviewSections } from '../model/useOverviewSections';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

/** "Needs attention" on a phone: quotes the most urgent item and opens the list. */
export function AttentionQuoteCard() {
  const { t } = useTranslations({ en, de });
  const { attention, openSection } = useOverviewSections();
  const [first] = attention;
  if (!first) return null;
  // Only problems that refuse a session start; other danger items, such as a due schedule, do not block.
  const blocking = attention.filter((item) => item.blocking).length;
  const hint = [
    attention.length > 1 ? t('attention.others', { number: attention.length - 1 }) : null,
    blocking ? t('attention.blocking', { number: blocking }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <button
      type="button"
      onClick={() => openSection(ATTENTION_DRAWER_KEY)}
      aria-haspopup="dialog"
      className={cn(
        'flex cursor-pointer flex-col gap-1 rounded-xl border-l-4 bg-surface p-3 text-left shadow-surface outline-accent focus-visible:outline-2',
        { danger: 'border-l-danger', warning: 'border-l-warning', accent: 'border-l-accent' }[first.severity],
      )}
      data-cy="resource-attention-card"
    >
      <span className="flex items-center gap-2 text-xs font-medium text-muted">
        <TriangleAlertIcon className="size-4" /> {t('attention.title')}
        <Chip size="sm" color={attentionTone(attention) ?? 'default'} variant="soft" className="ml-auto">
          {attention.length}
        </Chip>
      </span>
      <span className="text-sm font-semibold leading-snug wrap-anywhere">{first.title}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </button>
  );
}

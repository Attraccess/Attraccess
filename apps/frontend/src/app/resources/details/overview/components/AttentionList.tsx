import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { useOverviewSections } from '../model/useOverviewSections';
import { ATTENTION_DRAWER_KEY } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { AttentionRow } from './AttentionRow';

/** Every open problem, or the first `limit` of them with a link to the rest. */
export function AttentionList({ limit }: Readonly<{ limit?: number }>) {
  const { t } = useTranslations({ en, de });
  const { attention, openSection } = useOverviewSections();

  if (!attention.length) return <p className="text-sm text-muted">{t('attention.none')}</p>;
  const shown = limit ? attention.slice(0, limit) : attention;

  return (
    <div className="@container flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {shown.map((item) => (
          <AttentionRow key={item.id} item={item} />
        ))}
      </ul>
      {shown.length < attention.length && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onPress={() => openSection(ATTENTION_DRAWER_KEY)}
          data-cy="resource-attention-show-all"
        >
          {t('attention.more', { number: attention.length - shown.length })}
        </Button>
      )}
    </div>
  );
}

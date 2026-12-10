import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Card, Chip } from '@heroui/react';
import { TriangleAlertIcon } from 'lucide-react';
import { attentionTone } from '../model/attention';
import { useOverviewSections } from '../model/useOverviewSections';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { AttentionList } from './AttentionList';

/** "Needs attention" on desktop: the three most urgent items. */
export function AttentionCard() {
  const { t } = useTranslations({ en, de });
  const { attention } = useOverviewSections();
  if (!attention.length) return null;
  return (
    <Card data-cy="resource-attention-card">
      <Card.Header className="flex-row items-center gap-2">
        <TriangleAlertIcon className="size-4 text-muted" />
        <Card.Title className="flex-1">{t('attention.title')}</Card.Title>
        <Chip size="sm" color={attentionTone(attention) ?? 'default'} variant="soft">
          {attention.length}
        </Chip>
      </Card.Header>
      <Card.Content>
        <AttentionList limit={3} />
      </Card.Content>
    </Card>
  );
}

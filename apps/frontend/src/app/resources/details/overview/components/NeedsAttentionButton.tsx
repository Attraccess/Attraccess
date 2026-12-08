import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { ATTENTION_DRAWER_KEY } from '../model/types';
import { useOverviewSections } from '../model/useOverviewSections';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

/** Next to the tabs for viewers with a manager region. */
export function NeedsAttentionButton() {
  const { t } = useTranslations({ en, de });
  const { attention, hasManagerRegion, openSection } = useOverviewSections();
  if (!hasManagerRegion || !attention.length) return null;
  return (
    <Button
      variant="danger-soft"
      size="sm"
      className="shrink-0"
      aria-haspopup="dialog"
      onPress={() => openSection(ATTENTION_DRAWER_KEY)}
      data-cy="resource-needs-attention"
    >
      {t(attention.length === 1 ? 'attention.buttonOne' : 'attention.button', { number: attention.length })}
    </Button>
  );
}

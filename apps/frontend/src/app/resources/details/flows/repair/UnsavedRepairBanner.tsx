import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

/** Above the canvas of a stopped flow whose repaired version is not saved yet. */
export function UnsavedRepairBanner({ onBack }: Readonly<{ onBack: () => void }>) {
  const { t } = useFlowRepairTranslations();
  return (
    <StatusAlert status="warning" title={t('banner.title')}>
      <span className="flex flex-wrap items-center gap-2">
        {t('banner.description')}
        <Button size="sm" variant="secondary" onPress={onBack} data-cy="flow-repair-back">
          {t('banner.back')}
        </Button>
      </span>
    </StatusAlert>
  );
}

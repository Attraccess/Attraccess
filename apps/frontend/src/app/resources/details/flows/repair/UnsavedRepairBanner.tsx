import { Button, ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  /** Changes made on the canvas, which going back throws away. */
  hasEdits: boolean;
  onBack: () => void;
}

/** Above the canvas of a stopped flow whose repaired version is not saved yet. */
export function UnsavedRepairBanner({ hasEdits, onBack }: Readonly<Props>) {
  const { t } = useFlowRepairTranslations();
  return (
    <StatusAlert status="warning" title={t('banner.title')}>
      <span className="flex flex-wrap items-center gap-2">
        {t('banner.description')}
        {hasEdits ? (
          <ConfirmableButton
            label={t('banner.back')}
            status="warning"
            buttonProps={{ size: 'sm', variant: 'secondary' }}
            confirm={{
              title: t('banner.confirm.title'),
              message: t('banner.confirm.message'),
              confirmLabel: t('banner.confirm.confirm'),
              cancelLabel: t('banner.confirm.cancel'),
            }}
            onConfirm={onBack}
            data-cy="flow-repair-back"
          />
        ) : (
          <Button size="sm" variant="secondary" onPress={onBack} data-cy="flow-repair-back">
            {t('banner.back')}
          </Button>
        )}
      </span>
    </StatusAlert>
  );
}

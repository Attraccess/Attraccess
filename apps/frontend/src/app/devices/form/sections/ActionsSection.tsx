import { Button } from '@attraccess/plugins-frontend-ui';
import { PlayIcon, PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { newAction } from '../model/newItems';
import { useFormTranslations } from '../useFormTranslations';
import { ActionCard } from './ActionCard';
import { FormSection } from './FormSection';

export function ActionsSection() {
  const { t } = useFormTranslations();
  const { draft, change, kind } = useDeviceForm();
  return (
    <FormSection icon={<PlayIcon className="size-4" />} title={t('actions.title')} intro={t('actions.intro')}>
      {draft.actions.map((action, index) => (
        <ActionCard key={action.uid} index={index} action={action} />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => change((all) => ({ ...all, actions: [...all.actions, newAction(all, kind)] }))}
        data-cy="device-add-action"
      >
        <PlusIcon className="size-4" />
        {t('actions.add')}
      </Button>
    </FormSection>
  );
}

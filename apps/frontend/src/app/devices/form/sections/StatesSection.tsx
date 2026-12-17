import { Button } from '@attraccess/plugins-frontend-ui';
import { GaugeIcon, PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { newState } from '../model/newItems';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';
import { StateCard } from './StateCard';

export function StatesSection() {
  const { t } = useFormTranslations();
  const { draft, change, kind } = useDeviceForm();
  return (
    <FormSection icon={<GaugeIcon className="size-4" />} title={t('states.title')} intro={t('states.intro')}>
      {draft.states.map((state, index) => (
        <StateCard key={state.uid} index={index} state={state} />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => change((all) => ({ ...all, states: [...all.states, newState(all, kind)] }))}
        data-cy="device-add-state"
      >
        <PlusIcon className="size-4" />
        {t('states.add')}
      </Button>
    </FormSection>
  );
}

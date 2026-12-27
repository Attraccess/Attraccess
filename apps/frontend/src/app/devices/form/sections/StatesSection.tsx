import { Button } from '@attraccess/plugins-frontend-ui';
import { GaugeIcon, PlusIcon } from 'lucide-react';
import type { DraftAction, DraftState } from '../model/draft';
import { newState } from '../model/newItems';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';
import type { StateParts } from './itemParts';
import { StateCard } from './StateCard';

interface StatesSectionProps<Source> {
  states: readonly DraftState<Source>[];
  /** Of the same device, for which of them set a state. */
  actions: readonly DraftAction<unknown>[];
  onChange: (change: (states: DraftState<Source>[]) => DraftState<Source>[]) => void;
  /** The fields of the sources of the kind of device. */
  parts: StateParts<Source>;
}

/** What can be read from the device; each kind reads it its own way. */
export function StatesSection<Source>(props: Readonly<StatesSectionProps<Source>>) {
  const { states, actions, onChange, parts } = props;
  const { t } = useFormTranslations();
  return (
    <FormSection icon={<GaugeIcon className="size-4" />} title={t('states.title')} intro={t('states.intro')}>
      {states.map((state, index) => (
        <StateCard
          key={state.uid}
          index={index}
          state={state}
          siblings={states}
          actions={actions}
          onChange={onChange}
          parts={parts}
        />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => onChange((all) => [...all, newState(all, parts.newSource())])}
        data-cy="device-add-state"
      >
        <PlusIcon className="size-4" />
        {t('states.add')}
      </Button>
    </FormSection>
  );
}

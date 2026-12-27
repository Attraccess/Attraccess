import { Button } from '@attraccess/plugins-frontend-ui';
import { PlayIcon, PlusIcon } from 'lucide-react';
import type { DraftAction, DraftState } from '../model/draft';
import { newAction } from '../model/newItems';
import { useFormTranslations } from '../useFormTranslations';
import { ActionCard } from './ActionCard';
import { FormSection } from './FormSection';
import type { ActionParts } from './itemParts';

interface ActionsSectionProps<Request> {
  actions: readonly DraftAction<Request>[];
  /** Of the same device, for what an action sets. */
  states: readonly DraftState<unknown>[];
  onChange: (change: (actions: DraftAction<Request>[]) => DraftAction<Request>[]) => void;
  /** The fields of the requests of the kind of device. */
  parts: ActionParts<Request>;
}

/** What the device can be told to do; each kind sends it its own way. */
export function ActionsSection<Request>(props: Readonly<ActionsSectionProps<Request>>) {
  const { actions, states, onChange, parts } = props;
  const { t } = useFormTranslations();
  return (
    <FormSection icon={<PlayIcon className="size-4" />} title={t('actions.title')} intro={t('actions.intro')}>
      {actions.map((action, index) => (
        <ActionCard
          key={action.uid}
          index={index}
          action={action}
          siblings={actions}
          states={states}
          onChange={onChange}
          parts={parts}
        />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => onChange((all) => [...all, newAction(all, parts.newRequest())])}
        data-cy="device-add-action"
      >
        <PlusIcon className="size-4" />
        {t('actions.add')}
      </Button>
    </FormSection>
  );
}

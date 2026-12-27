import { Button } from '@heroui/react';
import { Trash2Icon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import type { DraftArgument, DraftSetState, DraftState } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { ActionSetStateValue } from './ActionSetStateValue';

const NOT_REPORTED = '-own';

interface ActionSetStateRowProps {
  path: string;
  entry: DraftSetState;
  states: readonly DraftState<unknown>[];
  inputs: readonly DraftArgument[];
  onChange: (entry: DraftSetState) => void;
  onRemove: () => void;
}

/** One state an action sets, and what it becomes. */
export function ActionSetStateRow({
  path,
  entry,
  states,
  inputs,
  onChange,
  onRemove,
}: Readonly<ActionSetStateRowProps>) {
  const { t } = useFormTranslations();
  const { clearIssue } = useDeviceForm();
  /** Which field shows a problem depends on both choices, so either of them takes back what was wrong before. */
  const choose = (next: DraftSetState) => {
    for (const field of ['state', 'value', 'argument']) clearIssue(`${path}.${field}`);
    onChange(next);
  };
  const state = states.find(({ uid }) => uid === entry.stateUid);
  const isOwn = entry.stateUid === null;
  return (
    <div className="grid grid-cols-[1fr_auto] items-start gap-3">
      <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
        <SelectInput
          path={isOwn ? `${path}.reported` : `${path}.state`}
          label={t('sets.state')}
          value={isOwn ? NOT_REPORTED : state?.uid}
          items={[
            ...states.map(({ uid, name, key }) => ({ key: uid, label: name || key })),
            { key: NOT_REPORTED, label: t('sets.notReported') },
          ]}
          onChange={(key) =>
            choose({ ...entry, stateUid: key === NOT_REPORTED ? null : key, choiceUid: null, value: null })
          }
        />
        {isOwn && (
          <TextInput
            path={`${path}.state`}
            label={t('sets.ownKey')}
            description={t('sets.ownKeyHint')}
            value={entry.ownKey}
            onChange={(ownKey) => onChange({ ...entry, ownKey })}
          />
        )}
        <ActionSetStateValue
          path={`${path}.value`}
          entry={entry}
          state={state}
          inputs={inputs}
          onChoose={choose}
          onChange={onChange}
        />
      </div>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        className="mt-6"
        aria-label={t('sets.remove', { name: state?.name || entry.ownKey || t('unnamed') })}
        onPress={onRemove}
      >
        <Trash2Icon className="size-4" />
      </Button>
    </div>
  );
}

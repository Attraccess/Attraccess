import { Button } from '@heroui/react';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import { TextInput } from '../fields/TextInput';
import type { DraftChoice } from '../model/draft';
import { replaced, without } from '../model/replaced';
import type { Suggestion } from '../samples/suggestions';
import { useFormTranslations } from '../useFormTranslations';

interface ChoicesEditorProps<Choice extends DraftChoice> {
  path: string;
  choices: readonly Choice[];
  onChange: (choices: Choice[]) => void;
  newChoice: () => Choice;
  /** The text that is sent or comes from the device. */
  textLabel: string;
  textOf: (choice: Choice) => string;
  withText: (choice: Choice, text: string) => Choice;
  /** What the device was seen sending; leave it out where nothing is heard. */
  textSuggestions?: readonly Suggestion[];
}

/** A list of choices: the text between Attraccess and the device, and what people read instead. */
export function ChoicesEditor<Choice extends DraftChoice>(props: Readonly<ChoicesEditorProps<Choice>>) {
  const { path, choices, onChange, newChoice, textLabel, textOf, withText, textSuggestions } = props;
  const { t } = useFormTranslations();
  const { issueAt, clearIssue, clearIssues } = useDeviceForm();
  const issue = issueAt(path);
  return (
    <fieldset className="flex flex-col items-start gap-3">
      <legend className="mb-1 text-sm font-medium">{t('choices.title')}</legend>
      {choices.map((choice, index) => (
        <div key={choice.uid} className="grid w-full grid-cols-[1fr_1fr_auto] items-start gap-3">
          {textSuggestions ? (
            <SuggestingTextInput
              path={`${path}.${index}.value`}
              label={textLabel}
              value={textOf(choice)}
              suggestions={textSuggestions}
              onChange={(text) => onChange(replaced(choices, withText(choice, text)))}
            />
          ) : (
            <TextInput
              path={`${path}.${index}.value`}
              label={textLabel}
              value={textOf(choice)}
              onChange={(text) => onChange(replaced(choices, withText(choice, text)))}
            />
          )}
          <TextInput
            path={`${path}.${index}.name`}
            label={t('choices.name')}
            value={choice.name}
            onChange={(name) => onChange(replaced(choices, { ...choice, name }))}
          />
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            className="mt-6"
            aria-label={t('choices.remove', { name: choice.name || textOf(choice) || index + 1 })}
            onPress={() => {
              clearIssues();
              onChange(without(choices, choice.uid));
            }}
          >
            <Trash2Icon className="size-4" />
          </Button>
        </div>
      ))}
      {issue && (
        <p role="alert" className="text-sm text-danger">
          {issue}
        </p>
      )}
      <Button
        size="sm"
        variant="secondary"
        onPress={() => {
          clearIssue(path);
          onChange([...choices, newChoice()]);
        }}
      >
        <PlusIcon className="size-4" />
        {t('choices.add')}
      </Button>
    </fieldset>
  );
}

import { Dropdown, DropdownItem, DropdownMenu, DropdownPopover, DropdownTrigger } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { BracesIcon } from 'lucide-react';
import { useRef, type ComponentProps } from 'react';
import type { DraftArgument } from '../model/draft';
import { placedKeyOf, placeholderOf } from '../model/withArgument';
import { useFormTranslations } from '../useFormTranslations';
import type { SuggestionSource } from '../samples/suggestions';
import { SuggestingTextInput } from './SuggestingTextInput';
import { TextInput } from './TextInput';

interface TemplateInputProps extends Omit<ComponentProps<typeof TextInput>, 'inputRef' | 'children'> {
  /** The inputs of the action that can be inserted; the button only shows when there are some. */
  inputs: readonly DraftArgument[];
  /** What it suggests from the broker, for a single line; leave it out where nothing is heard. */
  source?: SuggestionSource;
}

/** A text of an action, into which the inputs of the action can be inserted where the cursor is. */
export function TemplateInput({ inputs, source, ...field }: Readonly<TemplateInputProps>) {
  const { t } = useFormTranslations();
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const { value, onChange } = field;

  const insert = (key: string) => {
    const start = inputRef.current?.selectionStart ?? value.length;
    const end = inputRef.current?.selectionEnd ?? start;
    onChange(`${value.slice(0, start)}${placeholderOf(key)}${value.slice(end)}`);
  };

  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1">
      {source && !field.isMultiline ? (
        <SuggestingTextInput
          path={field.path}
          label={field.label}
          value={value}
          onChange={onChange}
          description={field.description}
          isRequired={field.isRequired}
          isReadOnly={field.isReadOnly}
          autoFocus={field.autoFocus}
          source={source}
          inputRef={inputRef}
        />
      ) : (
        <TextInput {...field} inputRef={inputRef} />
      )}
      {inputs.length > 0 && (
        <Dropdown>
          <DropdownTrigger
            className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} !inline-flex items-center gap-2`}
            aria-label={`${t('actions.insert')}: ${field.label}`}
          >
            <BracesIcon className="size-4" />
            {t('actions.insert')}
          </DropdownTrigger>
          <DropdownPopover>
            <DropdownMenu aria-label={t('actions.insert')} onAction={(key) => insert(String(key))}>
              {inputs.map((input) => (
                // Inserted under the key the request can use, also while another one is being typed.
                <DropdownItem key={input.uid} id={placedKeyOf(input)} textValue={input.name || input.key}>
                  {input.name || input.key}
                </DropdownItem>
              ))}
            </DropdownMenu>
          </DropdownPopover>
        </Dropdown>
      )}
    </div>
  );
}

import { Button, Description, Input, TextField } from '@heroui/react';
import { BracesIcon, SlidersHorizontalIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { InsertValueButton } from '../../../insertValue/InsertValueButton';
import { templateExpression } from '../../../insertValue/templatePath';
import { useTemplateInsertion } from '../../../insertValue/useTemplateInsertion';
import { DROP_TARGET_CLASS, useTemplatePathDrop } from '../../../insertValue/useTemplatePathDrop';
import { useSettingsReadOnly } from './settingsReadOnlyContext';
import { FieldLabelRow } from './FieldLabelRow';
import type { Property } from './ScalarPropertyInputs';
import { initializeValue } from './schema-values';
import { isTemplateValue } from './templateValue';

interface Props {
  schema: Property<unknown>;
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  description: ReactNode;
  hideLabel?: boolean;
  isRequired: boolean;
  tNodeTranslations: TFunction;
  /** The field for a fixed value, without its label and description. */
  children: ReactNode;
}

/** The inputs and buttons the Tab key reaches, as the steppers of a number field do not. */
const FOCUSABLE = ['input:not([type="hidden"])', 'textarea', 'button'].map((tag) => `${tag}:not([tabindex="-1"])`);

/**
 * A field that holds either a fixed value or a template expression, e.g. a number taken from an earlier node. A value
 * inserted or dropped while it holds a fixed value turns it into an expression.
 */
export function TemplatePropertyInput(props: Readonly<Props>) {
  const { schema, value, onChange, label, description, hideLabel, isRequired, tNodeTranslations: t, children } = props;
  const [wantsTemplate, setWantsTemplate] = useState(false);
  const readOnly = useSettingsReadOnly();
  const isTemplate = wantsTemplate || isTemplateValue(value);
  const labelId = useId();
  const helpId = useId();

  // The switch replaces the field: the focus goes to the new one, where the next thing is typed.
  const field = useRef<HTMLDivElement>(null);
  const wasSwitched = useRef(false);
  useEffect(() => {
    if (!wasSwitched.current) return;
    wasSwitched.current = false;
    const next = field.current?.querySelector<HTMLElement>(FOCUSABLE.join(','));
    next?.focus();
    if (next instanceof HTMLInputElement && isTemplate) next.setSelectionRange(next.value.length, next.value.length);
  }, [isTemplate]);

  const expression = isTemplate && typeof value === 'string' ? value : '';
  const { inputRef, caretProps, insert, focusField } = useTemplateInsertion<HTMLInputElement>(expression, onChange);

  const switchToTemplate = () => {
    wasSwitched.current = true;
    setWantsTemplate(true);
    onChange('');
  };
  const switchToFixed = () => {
    wasSwitched.current = true;
    setWantsTemplate(false);
    onChange(initializeValue(schema, undefined, isRequired));
  };
  const insertExpression = useCallback(
    (inserted: string) => {
      if (isTemplate) {
        insert(inserted);
        return;
      }
      // A fixed value and an expression do not mix: the expression takes the field's place.
      wasSwitched.current = true;
      setWantsTemplate(true);
      onChange(inserted);
    },
    [isTemplate, insert, onChange],
  );
  const drop = useTemplatePathDrop((path) => insertExpression(templateExpression(path)));

  const switchText = t(isTemplate ? 'nodes.genericConfig.template.useFixed' : 'nodes.genericConfig.template.use');
  const help = isTemplate ? (
    <>
      {description}
      {description ? ' ' : null}
      {t('nodes.genericConfig.template.hint', { example: '{{device.value}}' })}
    </>
  ) : (
    description
  );

  // The label and help sit above the field, outside its React Aria component: they are tied to it by their ids.
  const names = hideLabel ? { 'aria-label': label } : { 'aria-labelledby': labelId };
  const describedBy = help ? helpId : undefined;
  const focusFirstInput = () => field.current?.querySelector<HTMLElement>(FOCUSABLE.join(','))?.focus();

  return (
    <div className="flex flex-col gap-1 w-full">
      <FieldLabelRow
        id={labelId}
        onLabelClick={focusFirstInput}
        label={hideLabel ? undefined : label}
        isRequired={isRequired}
        // View mode shows the value, fixed or expression, without the buttons that would change it.
        actions={
          readOnly ? undefined : (
            <>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onPress={isTemplate ? switchToFixed : switchToTemplate}
                aria-label={`${switchText}: ${label}`}
              >
                {isTemplate ? <SlidersHorizontalIcon size={14} /> : <BracesIcon size={14} />}
                {switchText}
              </Button>
              <InsertValueButton fieldLabel={label} onInsert={insertExpression} focusField={focusField} />
            </>
          )
        }
      />
      {help ? (
        <Description id={helpId} className="block whitespace-pre-wrap">
          {help}
        </Description>
      ) : null}
      <div
        ref={field}
        {...drop.dropProps}
        // The field for a fixed value names itself; the group adds the label and help around it.
        {...(isTemplate ? {} : { role: 'group', ...names, 'aria-describedby': describedBy })}
        className={drop.isDropTarget ? `w-full ${DROP_TARGET_CLASS}` : 'w-full'}
        data-template-drop-target
      >
        {isTemplate ? (
          <TextField
            className="w-full"
            isRequired={isRequired}
            {...names}
            aria-describedby={describedBy}
            value={expression}
            onChange={onChange}
          >
            <Input ref={inputRef} {...caretProps} type="text" className="font-mono" placeholder="{{device.value}}" />
          </TextField>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

import { Button, Description, Input, Label, TextField } from '@heroui/react';
import { BracesIcon, SlidersHorizontalIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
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
  /** The field for a fixed value. */
  children: ReactNode;
}

/** The inputs and buttons the Tab key reaches, as the steppers of a number field do not. */
const FOCUSABLE = ['input:not([type="hidden"])', 'textarea', 'button'].map((tag) => `${tag}:not([tabindex="-1"])`);

/** A field that holds either a fixed value or a template expression, e.g. a number taken from an earlier node. */
export function TemplatePropertyInput(props: Readonly<Props>) {
  const { schema, value, onChange, label, description, hideLabel, isRequired, tNodeTranslations: t, children } = props;
  const [wantsTemplate, setWantsTemplate] = useState(false);
  const isTemplate = wantsTemplate || isTemplateValue(value);

  // The switch replaces the field: the focus goes to the new one, where the next thing is typed.
  const field = useRef<HTMLDivElement>(null);
  const wasSwitched = useRef(false);
  useEffect(() => {
    if (!wasSwitched.current) return;
    wasSwitched.current = false;
    field.current?.querySelector<HTMLElement>(FOCUSABLE.join(','))?.focus();
  }, [isTemplate]);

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

  const switchText = t(isTemplate ? 'nodes.genericConfig.template.useFixed' : 'nodes.genericConfig.template.use');
  return (
    <div className="flex flex-col items-start gap-1 w-full">
      <div ref={field} className="w-full">
        {isTemplate ? (
          <TextField
            className="w-full"
            isRequired={isRequired}
            aria-label={hideLabel ? label : undefined}
            value={typeof value === 'string' ? value : ''}
            onChange={onChange}
          >
            {!hideLabel && <Label>{label}</Label>}
            <Input type="text" className="font-mono" placeholder="{{device.value}}" />
            <Description className="whitespace-pre-wrap">
              {description}
              {description ? ' ' : null}
              {t('nodes.genericConfig.template.hint', { example: '{{device.value}}' })}
            </Description>
          </TextField>
        ) : (
          children
        )}
      </div>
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
    </div>
  );
}

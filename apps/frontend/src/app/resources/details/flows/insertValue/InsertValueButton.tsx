import { Button, Popover } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { BracesIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { InsertValueMenu } from './InsertValueMenu';
import { templateExpression } from './templatePath';
import { useSettingsReadOnly } from '../node/editor/property-input/settingsReadOnlyContext';
import de from './de.json';
import en from './en.json';

interface Props {
  /** The label of the field the value goes into, for the button's accessible name. */
  fieldLabel: string;
  /** Called with the expression of the chosen value, e.g. `{{user.name}}`. */
  onInsert: (expression: string) => void;
  /** Puts the focus back in the field, where the next thing is typed. */
  focusField?: () => void;
}

/** How long after a choice the closing popover may still hand the focus back to this button. */
const RETURN_FOCUS_MS = 1000;

/**
 * "{ } Insert value": picks a value of the input data, the resource or a variable and inserts its expression. Not shown
 * while the flow can only be viewed.
 */
export function InsertValueButton({ fieldLabel, onInsert, focusField }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const [isOpen, setIsOpen] = useState(false);
  const readOnly = useSettingsReadOnly();
  // The popover returns the focus to this button once it has closed, after the field took it: pass it on to the field.
  const choseAt = useRef<number | null>(null);
  const passFocusOn = () => {
    const chose = choseAt.current;
    choseAt.current = null;
    if (chose !== null && performance.now() - chose < RETURN_FOCUS_MS) focusField?.();
  };
  if (readOnly) return null;
  return (
    <Popover isOpen={isOpen} onOpenChange={setIsOpen}>
      <Button
        size="sm"
        variant="ghost"
        aria-label={t('insertValue.buttonFor', { field: fieldLabel })}
        onFocus={passFocusOn}
      >
        <BracesIcon size={14} aria-hidden="true" />
        {t('insertValue.button')}
      </Button>
      <Popover.Content placement="bottom end" className="w-[min(24rem,calc(100vw-24px))]">
        <Popover.Dialog aria-label={t('insertValue.button')}>
          <InsertValueMenu
            onChoose={(path) => {
              choseAt.current = performance.now();
              setIsOpen(false);
              onInsert(templateExpression(path));
            }}
          />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

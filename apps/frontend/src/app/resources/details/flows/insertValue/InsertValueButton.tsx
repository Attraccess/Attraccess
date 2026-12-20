import { Button, Popover } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { BracesIcon } from 'lucide-react';
import { useState } from 'react';
import { InsertValueMenu } from './InsertValueMenu';
import { templateExpression } from './templatePath';
import de from './de.json';
import en from './en.json';

interface Props {
  /** The label of the field the value goes into, for the button's accessible name. */
  fieldLabel: string;
  /** Called with the expression of the chosen value, e.g. `{{user.name}}`. */
  onInsert: (expression: string) => void;
}

/** "{ } Insert value": picks a value of the input data, the resource or a variable and inserts its expression. */
export function InsertValueButton({ fieldLabel, onInsert }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Popover isOpen={isOpen} onOpenChange={setIsOpen}>
      <Button size="sm" variant="ghost" aria-label={t('insertValue.buttonFor', { field: fieldLabel })}>
        <BracesIcon size={14} aria-hidden="true" />
        {t('insertValue.button')}
      </Button>
      <Popover.Content placement="bottom end" className="w-[min(24rem,calc(100vw-24px))]">
        <Popover.Dialog aria-label={t('insertValue.button')}>
          <InsertValueMenu
            onChoose={(path) => {
              setIsOpen(false);
              onInsert(templateExpression(path));
            }}
          />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

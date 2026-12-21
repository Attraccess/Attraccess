import { Card } from '@heroui/react';
import type { ReactNode } from 'react';
import { useDataZoneVariant } from './dataZoneContext';

interface Props {
  /** The step's title and description, at the top of the card (wide dialog only). */
  heading?: ReactNode;
  children: ReactNode;
  /** Cancel / Apply, or Close in view mode, at the bottom of the card (wide dialog only). */
  footer?: ReactNode;
}

const CARD_CLASS = {
  column: 'z-10 -my-3 flex min-h-0 min-w-0 flex-col gap-0 bg-overlay p-0 shadow-overlay',
  tab: 'bg-overlay shadow-overlay',
} as const;

/**
 * The settings of a step, raised above the recessed data zones. In the wide dialog it is the middle column and holds
 * everything about the step: its title (which names the dialog), the form, which scrolls inside it, and the dialog's
 * buttons. On the Settings tab below 1024px it holds only the form; the dialog has the title and the buttons.
 */
export function NodeSettingsCard({ heading, children, footer }: Readonly<Props>) {
  const variant = useDataZoneVariant();
  return (
    <Card variant="default" className={CARD_CLASS[variant]} data-cy="node-editor-settings">
      {heading ? (
        <Card.Header className="flex flex-col items-start gap-1 border-b border-separator p-5">{heading}</Card.Header>
      ) : null}
      <Card.Content className={variant === 'column' ? 'min-h-0 flex-1 overflow-auto p-5' : undefined}>
        {children}
      </Card.Content>
      {footer ? (
        <Card.Footer className="flex flex-wrap justify-end gap-2 border-t border-separator p-4">{footer}</Card.Footer>
      ) : null}
    </Card>
  );
}

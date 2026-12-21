import { Card, ModalHeading } from '@heroui/react';
import type { ReactNode } from 'react';
import { getDomainDef, nodeTypeDomain } from '../../../nodeCatalog/domains';

interface Props {
  /** Picks the step's icon: the one of its catalog domain. */
  nodeType: string;
  title: string;
  description: string;
  /** Below the description, e.g. that a trigger has no input. */
  note?: ReactNode;
  children: ReactNode;
  /** Cancel / Apply, or Close in view mode. */
  footer: ReactNode;
}

/**
 * The settings of a step in the wide node dialog: a raised card between the recessed Input and Output zones that
 * holds everything about the step, its title (which names the dialog), the form and the dialog's buttons.
 */
export function NodeSettingsCard({ nodeType, title, description, note, children, footer }: Readonly<Props>) {
  const Icon = getDomainDef(nodeTypeDomain(nodeType)).icon;
  return (
    <Card
      variant="default"
      className="z-10 -my-3 flex min-h-0 min-w-0 flex-col gap-0 bg-overlay p-0 shadow-overlay"
      data-cy="node-editor-settings"
    >
      <Card.Header className="flex flex-col items-start gap-1 border-b border-separator p-5">
        <div className="flex items-center gap-2">
          <Icon width={18} height={18} className="flex-none text-accent" aria-hidden data-cy="node-editor-icon" />
          <ModalHeading className="text-lg font-semibold">{title}</ModalHeading>
        </div>
        {description ? <p className="text-sm text-muted">{description}</p> : null}
        {note}
      </Card.Header>
      <Card.Content className="min-h-0 flex-1 overflow-auto p-5">{children}</Card.Content>
      <Card.Footer className="flex flex-wrap justify-end gap-2 border-t border-separator p-4">{footer}</Card.Footer>
    </Card>
  );
}

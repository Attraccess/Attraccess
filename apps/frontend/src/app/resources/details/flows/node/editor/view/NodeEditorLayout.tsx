import { StandardModal } from '@attraccess/plugins-frontend-ui';
import { NodeEditorContent, type NodeEditorContentProps } from './NodeEditorContent';

interface Props extends NodeEditorContentProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

/**
 * The dialog's own background is the recessed level the Input and Output zones sit on. From 1024px (`lg`) it is as
 * wide as the three columns allow and leaves the padding to them.
 */
const DIALOG_CLASS = 'bg-surface-secondary dark:bg-background lg:max-w-7xl lg:p-0';

/**
 * The node dialog: one modal at every width, so crossing 1024px while it is open only changes its content. The step's
 * title (a ModalHeading in the content) names it.
 */
export function NodeEditorLayout({ isOpen, onOpenChange, ...content }: Readonly<Props>) {
  return (
    <StandardModal size="full" isOpen={isOpen} onOpenChange={onOpenChange} dialogProps={{ className: DIALOG_CLASS }}>
      <NodeEditorContent {...content} />
    </StandardModal>
  );
}

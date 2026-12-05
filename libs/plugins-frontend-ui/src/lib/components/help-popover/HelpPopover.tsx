import { Button, Popover } from '@heroui/react';
import { CircleHelpIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export interface HelpPopoverProps {
  /** Accessible name of the button, phrased as the question it answers, for example "What is a fabric?". */
  label: string;
  /** Optional heading inside the popover. */
  title?: ReactNode;
  /** The extra detail. Essential meaning belongs in visible text next to the term, not only here. */
  children: ReactNode;
  'data-cy'?: string;
}

/**
 * A small "?" button that opens more detail in a popover. It opens on press, so it works with a mouse, touch and the
 * keyboard (Enter or Space), unlike a hover tooltip. Use it only for optional detail next to visible help text.
 */
export function HelpPopover({ label, title, children, 'data-cy': dataCy }: Readonly<HelpPopoverProps>) {
  return (
    <Popover>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label={label}
        className="h-6 w-6 min-w-6 align-middle"
        data-cy={dataCy}
      >
        <CircleHelpIcon size={16} aria-hidden="true" />
      </Button>
      <Popover.Content className="max-w-[min(24rem,calc(100vw-24px))]">
        <Popover.Dialog aria-label={title ? undefined : label} data-cy={dataCy ? `${dataCy}-content` : undefined}>
          {title && <Popover.Heading className="font-semibold">{title}</Popover.Heading>}
          <div className="text-sm">{children}</div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

import { Button, ButtonProps } from '@attraccess/plugins-frontend-ui';
import { cn, Popover } from '@heroui/react';
import { ChevronDownIcon } from 'lucide-react';
import { ReactNode } from 'react';

interface FilterPopoverProps {
  /** Says which filter the button is and what it is set to. */
  label: string;
  /** What the button shows. */
  children: ReactNode;
  panel: ReactNode;
  /** The filter differs from the standard. */
  isSet?: boolean;
  /** Shows its whole text; the other buttons give way. */
  isRigid?: boolean;
  variant?: ButtonProps['variant'];
  'data-cy': string;
}

/** A button of the filter bar and the panel it opens. */
export function FilterPopover(props: Readonly<FilterPopoverProps>) {
  return (
    <Popover>
      <Button
        variant={props.isSet ? 'secondary' : (props.variant ?? 'outline')}
        // The shared button wraps its content in a span, which has to shrink for the text to be cut off.
        className={cn(
          props.isRigid ? 'shrink-0' : 'min-w-0 shrink [&>span]:min-w-0',
          props.isSet && 'font-semibold ring-1 ring-accent',
        )}
        aria-label={props.label}
        data-cy={props['data-cy']}
      >
        {props.children}
        <ChevronDownIcon className="size-4 shrink-0" aria-hidden />
      </Button>
      <Popover.Content placement="bottom start" className="max-w-[calc(100vw-2rem)] overflow-y-auto">
        <Popover.Dialog aria-label={props.label}>{props.panel}</Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

import type { ReactNode } from 'react';
import { cn } from '@heroui/react';
import { TriangleAlertIcon } from 'lucide-react';
import { Button } from '@attraccess/plugins-frontend-ui';

/** `line` is the row of the side panel, `tile` the button above the access list on narrow screens. */
export type TopicVariant = 'line' | 'tile';

interface TopicEntryProps {
  variant: TopicVariant;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  /** What the viewer may do. Without it the entry is read-only text. */
  action?: {
    label: string;
    onPress: () => void;
    /** Acts or leaves the page at once, instead of opening a drawer. */
    isDirect?: boolean;
  };
  /** Something waits for an administrator. Shown by a warning icon and colour; the value says what. */
  isAttention?: boolean;
  'data-cy'?: string;
}

/** One account topic with its current value and, on demand, its task. */
export function TopicEntry(props: Readonly<TopicEntryProps>) {
  const { variant, icon, label, value, action, isAttention = false } = props;
  const dataCy = props['data-cy'];
  const warning = isAttention ? (
    <TriangleAlertIcon className="size-4 shrink-0 text-warning" aria-hidden="true" />
  ) : null;

  if (variant === 'line') {
    return (
      <div className="flex items-center justify-between gap-3 border-b border-separator py-3" data-cy={dataCy}>
        <div className="min-w-0">
          <p className="text-sm text-muted">{label}</p>
          <div className={cn('flex items-center gap-1.5 wrap-anywhere', isAttention && 'font-medium')}>
            {warning}
            <span>{value}</span>
          </div>
        </div>
        {action ? (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 text-accent"
            onPress={action.onPress}
            aria-label={`${action.label}: ${label}`}
            aria-haspopup={action.isDirect ? undefined : 'dialog'}
            data-cy={dataCy ? `${dataCy}-action` : undefined}
          >
            {action.label}
          </Button>
        ) : null}
      </div>
    );
  }

  const content = (
    <>
      <span className={cn('shrink-0 [&_svg]:size-5', isAttention ? 'text-warning' : 'text-accent')} aria-hidden="true">
        {isAttention ? <TriangleAlertIcon /> : icon}
      </span>
      <span className="flex min-w-0 flex-col text-left">
        <span className="font-medium wrap-anywhere">{label}</span>
        <span className={cn('text-sm wrap-anywhere', isAttention ? 'text-foreground' : 'text-muted')}>{value}</span>
      </span>
    </>
  );
  const className = cn(
    'flex h-full min-h-16 w-full items-center justify-start gap-2 rounded-lg px-3 py-2 text-sm whitespace-normal',
    isAttention ? 'bg-warning/15' : 'bg-default/50',
  );

  return action ? (
    <Button
      variant="ghost"
      className={className}
      onPress={action.onPress}
      aria-haspopup={action.isDirect ? undefined : 'dialog'}
      data-cy={dataCy}
    >
      {content}
    </Button>
  ) : (
    // The margin HeroUI gives a button's icon, so that the text lines up with the other tiles.
    <div className={cn(className, '[&_svg]:-mx-0.5')} data-cy={dataCy}>
      {content}
    </div>
  );
}

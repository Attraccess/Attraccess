// Shared accent-bordered HeroUI Card wrapper for "current usage session" states
// Keeps the active / other-user session cards visually consistent (ATT-538)
import { HTMLAttributes, ReactNode, useContext } from 'react';
import { Card, CardContent, Chip, cn } from '@heroui/react';
import { FramedSessionContext } from './framedSessionContext';

type SessionAccent = 'success' | 'warning' | 'danger';

const accentClasses: Record<SessionAccent, string> = {
  success: 'border-l-success bg-success/5',
  warning: 'border-l-warning bg-warning/5',
  danger: 'border-l-danger bg-danger/5',
};

interface SessionStatusCardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'title'> {
  accent: SessionAccent;
  statusLabel: ReactNode;
  /** Render a pulsing decorative dot before the status label (e.g. a live indicator). */
  pulse?: boolean;
  /** Center the status chip instead of left-aligning it. */
  centerStatus?: boolean;
  /** Extra classes for the card body (e.g. text alignment). */
  bodyClassName?: string;
  chipDataCy?: string;
  /**
   * The chip only repeats the status chip that every page framing the card (resource page, kiosk) shows next to the
   * resource name, so a framed card leaves it out. A chip with its own information (e.g. parallel session counts)
   * leaves this unset.
   */
  repeatsPageStatus?: boolean;
  children: ReactNode;
}

export function SessionStatusCard({
  accent,
  statusLabel,
  pulse,
  centerStatus,
  bodyClassName,
  chipDataCy,
  repeatsPageStatus,
  children,
  ...rest
}: SessionStatusCardProps) {
  const isFramed = useContext(FramedSessionContext);
  const showChip = !(isFramed && repeatsPageStatus);

  const content = (
    <>
      {showChip && (
        <div className={cn('flex items-center gap-2', centerStatus ? 'justify-center' : 'justify-between')}>
          <Chip color={accent} data-cy={chipDataCy}>
            {pulse ? (
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                {statusLabel}
              </span>
            ) : (
              statusLabel
            )}
          </Chip>
        </div>
      )}
      {children}
    </>
  );

  // A second box inside the surrounding card would only cost space.
  if (isFramed) {
    return (
      <div className={cn('space-y-3', bodyClassName)} {...rest}>
        {content}
      </div>
    );
  }

  return (
    <Card className={cn('border-l-4', accentClasses[accent])} {...rest}>
      <CardContent className={cn('p-4 space-y-4', bodyClassName)}>{content}</CardContent>
    </Card>
  );
}

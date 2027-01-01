// One thing to know, in a line or two: many of them fit where a full alert would push everything else away.
import type { ReactNode } from 'react';
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react';

const LOOKS = {
  danger: { Icon: CircleAlertIcon, color: 'pr:text-danger' },
  warning: { Icon: TriangleAlertIcon, color: 'pr:text-warning' },
  info: { Icon: InfoIcon, color: 'pr:text-accent' },
  success: { Icon: CircleCheckIcon, color: 'pr:text-success' },
};

export function Note({
  status,
  children,
  role,
  dataCy,
}: {
  status: keyof typeof LOOKS;
  children: ReactNode;
  /** `alert` tells screen readers when it appears. */
  role?: 'alert' | 'status';
  dataCy?: string;
}) {
  const { Icon, color } = LOOKS[status];
  return (
    <div role={role} data-cy={dataCy} className="pr:flex pr:items-start pr:gap-2 pr:text-sm">
      <Icon aria-hidden className={`pr:mt-0.5 pr:size-4 pr:shrink-0 ${color}`} />
      <div className="pr:flex pr:min-w-0 pr:flex-1 pr:flex-col pr:items-start pr:gap-1.5 pr:wrap-anywhere">
        {children}
      </div>
    </div>
  );
}

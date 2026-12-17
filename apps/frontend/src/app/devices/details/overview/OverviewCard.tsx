import { Card } from '@heroui/react';
import type { ReactNode } from 'react';

interface OverviewCardProps {
  title: string;
  /** Next to the title: a live mark, a button. */
  accessory?: ReactNode;
  description?: string;
  children: ReactNode;
  'data-cy'?: string;
}

/** One card of the overview: a titled group, like the sections of the resource settings. */
export function OverviewCard({
  title,
  accessory,
  description,
  children,
  'data-cy': dataCy,
}: Readonly<OverviewCardProps>) {
  return (
    <Card data-cy={dataCy}>
      <Card.Header className="flex-row flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Card.Title className="text-base">{title}</Card.Title>
          {description && <Card.Description>{description}</Card.Description>}
        </div>
        {accessory}
      </Card.Header>
      <Card.Content>{children}</Card.Content>
    </Card>
  );
}

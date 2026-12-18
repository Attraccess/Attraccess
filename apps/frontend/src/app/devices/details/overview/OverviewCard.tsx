import { Card } from '@heroui/react';
import type { ReactNode } from 'react';

export type CardLevel = 2 | 3;

interface OverviewCardProps {
  title: string;
  /** Next to the title: a live mark, a button. */
  accessory?: ReactNode;
  description?: string;
  /** The level of its heading: 2 when no part heading stands above it. */
  level?: CardLevel;
  children: ReactNode;
  'data-cy'?: string;
}

/** One card of the overview: a titled group, like the sections of the resource settings. */
export function OverviewCard({
  title,
  accessory,
  description,
  level = 3,
  children,
  'data-cy': dataCy,
}: Readonly<OverviewCardProps>) {
  return (
    <Card data-cy={dataCy}>
      <Card.Header className="flex-row flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Card.Title
            className="text-base"
            render={level === 2 ? ({ children, ...props }) => <h2 {...props}>{children}</h2> : undefined}
          >
            {title}
          </Card.Title>
          {description && <Card.Description>{description}</Card.Description>}
        </div>
        {accessory}
      </Card.Header>
      <Card.Content>{children}</Card.Content>
    </Card>
  );
}

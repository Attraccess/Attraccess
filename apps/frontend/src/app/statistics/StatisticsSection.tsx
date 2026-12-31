import { Card } from '@heroui/react';
import { ReactNode } from 'react';

interface StatisticsSectionProps {
  title: string;
  description?: string;
  children: ReactNode;
}

export function StatisticsSection({ title, description, children }: Readonly<StatisticsSectionProps>) {
  return (
    <Card>
      <Card.Header className="flex flex-col gap-1">
        <Card.Title>{title}</Card.Title>
        {description && <Card.Description>{description}</Card.Description>}
      </Card.Header>
      <Card.Content className="@container">{children}</Card.Content>
    </Card>
  );
}

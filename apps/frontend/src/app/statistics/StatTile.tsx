import { Card } from '@heroui/react';
import { ReactNode } from 'react';

interface StatTileProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}

export function StatTile({ label, value, hint }: Readonly<StatTileProps>) {
  return (
    <Card>
      <Card.Content className="flex flex-col gap-1">
        <span className="text-sm text-muted">{label}</span>
        <span className="text-2xl font-semibold">{value}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </Card.Content>
    </Card>
  );
}

import { Card, Chip } from '@heroui/react';
import { Link } from 'react-router-dom';
import type { OverviewSection } from '../model/types';
import { SectionBody } from './SectionBody';

/** A section as a full card: a heading with its main link, then the body. */
export function SectionCard({ section }: Readonly<{ section: OverviewSection }>) {
  const { summary, link } = section.state;
  return (
    <Card className="@container" data-cy={`resource-card-${section.key}`}>
      <Card.Header className="flex-row items-center gap-2">
        <span className="text-muted">{section.icon}</span>
        <Card.Title className="flex-1">{section.title}</Card.Title>
        {!!summary?.count && (
          <Chip size="sm" color={summary.tone === 'danger' ? 'danger' : 'warning'} variant="soft">
            {summary.count}
          </Chip>
        )}
        {link && (
          <Link to={link.href} className="shrink-0 text-sm text-accent hover:underline">
            {link.label}
          </Link>
        )}
      </Card.Header>
      <Card.Content>
        <SectionBody section={section} />
      </Card.Content>
    </Card>
  );
}

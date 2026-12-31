import { Card } from '@heroui/react';
import { useOverviewSections } from '../model/useOverviewSections';
import { SectionBody } from './SectionBody';

/** What plugins add to operate the machine itself: a card each, directly below the action card. */
export function ControlCards() {
  const { sections } = useOverviewSections();
  return sections
    .filter((section) => section.zone === 'controls')
    .map((section) => (
      <Card key={section.key} role="region" aria-label={section.title} data-cy={`resource-card-${section.key}`}>
        <Card.Content>
          <SectionBody section={section} />
        </Card.Content>
      </Card>
    ));
}

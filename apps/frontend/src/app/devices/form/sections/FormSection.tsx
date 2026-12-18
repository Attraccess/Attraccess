import { Card } from '@heroui/react';
import type { ReactNode } from 'react';

interface FormSectionProps {
  icon: ReactNode;
  title: string;
  intro?: string;
  children: ReactNode;
}

/**
 * One group of the device form: a card with a title, like the sections of the resource settings. Its heading is an h2:
 * the form stands right under the page's h1, on the add page and in the Settings tab.
 */
export function FormSection({ icon, title, intro, children }: Readonly<FormSectionProps>) {
  return (
    <Card>
      <Card.Header>
        <Card.Title
          className="flex items-center gap-2 text-base"
          render={({ children: heading, ...props }) => <h2 {...props}>{heading}</h2>}
        >
          {icon}
          {title}
        </Card.Title>
        {intro && <Card.Description>{intro}</Card.Description>}
      </Card.Header>
      <Card.Content className="flex flex-col items-stretch gap-4">{children}</Card.Content>
    </Card>
  );
}

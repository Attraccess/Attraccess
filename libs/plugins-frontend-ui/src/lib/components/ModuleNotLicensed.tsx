import { Card } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { LockKeyholeIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface ModuleNotLicensedProps {
  title: string;
  /** What the license lacks and what to do about it. */
  description: string;
  /** Where the license can be changed; only for users who may change it. */
  settingsLink?: { label: string; href: string };
  'data-cy'?: string;
}

/**
 * Takes the place of a page or section whose license module is missing, so the page is neither blank nor sends
 * requests the license refuses. The host fills in the text; plugins can use it for their own modules too.
 */
export function ModuleNotLicensed({
  title,
  description,
  settingsLink,
  'data-cy': dataCy = 'module-not-licensed',
}: Readonly<ModuleNotLicensedProps>) {
  return (
    <Card className="w-full" data-cy={dataCy}>
      <Card.Content className="flex flex-col items-center gap-3 py-8 text-center">
        <LockKeyholeIcon size={32} className="text-muted" aria-hidden="true" />
        <Card.Title>{title}</Card.Title>
        <Card.Description className="max-w-prose">{description}</Card.Description>
        {settingsLink && (
          // A router link styled as a button: HeroUI's Link would add its own hover underline.
          <Link
            to={settingsLink.href}
            className={buttonVariants({ variant: 'primary', size: 'sm' })}
            data-cy={`${dataCy}-settings-link`}
          >
            {settingsLink.label}
          </Link>
        )}
      </Card.Content>
    </Card>
  );
}

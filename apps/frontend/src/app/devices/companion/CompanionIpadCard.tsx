import { Card, Link } from '@heroui/react';
import { installedDocsPath } from '../../../utils/docsLinks';
import { useCompanionTranslations } from './useCompanionTranslations';

/** An iPad gets its app another way than a PC: the guide explains it. */
export function CompanionIpadCard() {
  const { t, language } = useCompanionTranslations();
  return (
    <Card data-cy="companion-ipad">
      <Card.Header className="flex flex-col items-start gap-1">
        <Card.Title className="text-base" render={({ children, ...props }) => <h2 {...props}>{children}</h2>}>
          {t('ipad.title')}
        </Card.Title>
        <Card.Description>{t('ipad.subtitle')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col items-start gap-2 text-sm">
        <p>{t('ipad.text')}</p>
        <Link href={installedDocsPath('devices/companion-ipad', language)} target="_blank" rel="noopener noreferrer">
          {t('ipad.guide')}
          <Link.Icon />
        </Link>
      </Card.Content>
    </Card>
  );
}

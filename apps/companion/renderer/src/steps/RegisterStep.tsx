import { Heading, Spinner } from '@heroui/react';
import { t } from '../translate';

interface Props {
  statusText: string;
}

export function RegisterStep({ statusText }: Props) {
  return (
    <>
      <div>
        <Heading>{t('register.title')}</Heading>
        <p className="text-sm leading-5 text-muted">{t('register.description')}</p>
      </div>
      <div className="flex items-center gap-2 text-fg-muted text-sm">
        <Spinner />
        <span>{statusText || t('register.connecting')}</span>
      </div>
    </>
  );
}

import type { DeviceAttentionDto } from '@attraccess/react-query-client';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { useDetailsTranslations } from './useDetailsTranslations';

/** What somebody should look at, such as an empty battery. */
export function DeviceAttention({ attention }: Readonly<{ attention: readonly DeviceAttentionDto[] }>) {
  const { t, language } = useDetailsTranslations();
  return attention.map(({ key, severity, text, link }) => (
    <StatusAlert key={key} status={severity === 'info' ? 'accent' : severity} title={text[language]}>
      {link && (
        <Link to={link} className="text-accent hover:underline">
          {t('attentionLink')}
        </Link>
      )}
    </StatusAlert>
  ));
}

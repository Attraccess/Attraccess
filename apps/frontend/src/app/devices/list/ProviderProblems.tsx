import type { DeviceProviderDto } from '@attraccess/react-query-client';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useListTranslations } from './useListTranslations';

/** Why devices of some plugins are missing from the list or cannot be read. */
export function ProviderProblems({ providers }: Readonly<{ providers: readonly DeviceProviderDto[] }>) {
  const { t, language } = useListTranslations();
  const problems = providers.filter(({ status }) => status !== 'ready');
  if (problems.length === 0) return null;
  return (
    <div className="mb-4">
      <StatusAlert status="warning" title={t('providers.title')} data-cy="device-provider-problems">
        <ul className="list-disc pl-5">
          {problems.map(({ key, name, status, reason }) => (
            <li key={key} className="wrap-anywhere">
              {t(`providers.status.${status}`, { provider: name })}
              {/* The text for a missing provider already says why. */}
              {status !== 'missing' && reason && ` ${reason[language]}`}
            </li>
          ))}
        </ul>
      </StatusAlert>
    </div>
  );
}

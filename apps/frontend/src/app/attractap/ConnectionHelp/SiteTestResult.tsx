import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { getBaseUrl } from '../../../api';
import { CauseExplanation } from './CauseExplanation';
import { CheckRow } from './CheckRow';
import { isFullyTested, siteCause, type SiteFinding } from './findings';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

/** What the site test found, and what to do about it. */
export function SiteTestResult({ finding }: Readonly<{ finding: SiteFinding }>) {
  const { t } = useConnectionHelpTranslations();
  const { browserWebSocket, server } = finding;
  const cause = siteCause(finding);
  const checks = server?.checks ?? [];
  const isPartly = checks.some(({ status }) => status === 'not_tested');
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        <CheckRow name="browser" status={browserWebSocket ? 'ok' : 'failed'} />
        {checks.map(({ check, status, finding: detail }) => (
          <CheckRow key={check} name={check} status={status} detail={detail} />
        ))}
      </ul>
      {!server && <StatusAlert status="warning" title={t('site.serverFailed')} />}
      {server && !server.applicationUrl && (
        <StatusAlert status="warning" title={t('site.noApplicationUrl.title')}>
          {t('site.noApplicationUrl.text')}
        </StatusAlert>
      )}
      {server?.applicationUrl && server.applicationUrl !== getBaseUrl() && (
        <StatusAlert status="warning" title={t('site.differentAddress.title')}>
          {t('site.differentAddress.text', { browser: getBaseUrl(), application: server.applicationUrl })}
        </StatusAlert>
      )}
      {cause ? (
        <CauseExplanation cause={cause} />
      ) : (
        <>
          {isPartly && server?.applicationUrl && (
            <StatusAlert status="warning" title={t('site.untested.title')}>
              {t('site.untested.text')}
            </StatusAlert>
          )}
          {isFullyTested(finding) && (
            <StatusAlert status="success" title={t('site.ok.title')}>
              {t('site.ok.text')}
            </StatusAlert>
          )}
        </>
      )}
    </div>
  );
}

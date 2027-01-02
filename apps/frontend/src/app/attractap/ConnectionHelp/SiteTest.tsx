import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useTestReaderSite } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { useState } from 'react';
import { getBaseUrl } from '../../../api';
import { CauseExplanation } from './CauseExplanation';
import { checkWebSocketInBrowser } from './checkWebSocketInBrowser';
import { isFullyTested, siteCause, type SiteFinding } from './findings';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const CHIP_COLORS = { ok: 'success', failed: 'danger', not_tested: 'warning', skipped: 'default' } as const;

interface SiteTestProps {
  finding: SiteFinding | null;
  onFinding: (finding: SiteFinding) => void;
}

/** Step 1: whether an Attractap could connect to this site, seen from this browser and from the server. */
export function SiteTest({ finding, onFinding }: Readonly<SiteTestProps>) {
  const { t } = useConnectionHelpTranslations();
  const { mutateAsync: testOnServer } = useTestReaderSite();
  const [isRunning, setIsRunning] = useState(false);

  const run = async () => {
    setIsRunning(true);
    try {
      const [browserWebSocket, server] = await Promise.all([
        checkWebSocketInBrowser(getBaseUrl()),
        testOnServer({}).catch((error: unknown) => {
          console.error('The server could not test the site', error);
          return null;
        }),
      ]);
      onFinding({ browserWebSocket, server });
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p>{t('site.description')}</p>
      <Button
        variant={finding ? 'secondary' : 'primary'}
        onPress={run}
        isPending={isRunning}
        className="self-start"
        data-cy="connection-help-site-run"
      >
        {t(isRunning ? 'site.running' : finding ? 'site.again' : 'site.run')}
      </Button>
      {finding && !isRunning && <SiteTestResult finding={finding} />}
    </div>
  );
}

function SiteTestResult({ finding }: Readonly<{ finding: SiteFinding }>) {
  const { t } = useConnectionHelpTranslations();
  const { browserWebSocket, server } = finding;
  const cause = siteCause(finding);
  const checks = server?.checks ?? [];
  const isPartly = checks.some(({ status }) => status === 'not_tested');
  return (
    <div className="flex flex-col gap-4" role="status">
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

interface CheckRowProps {
  name: string;
  status: keyof typeof CHIP_COLORS;
  detail?: string | null;
}

function CheckRow({ name, status, detail }: Readonly<CheckRowProps>) {
  const { t } = useConnectionHelpTranslations();
  return (
    <li className="flex flex-col gap-1" data-cy={`connection-help-check-${name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{t(`site.checks.${name}`)}</span>
        <Chip color={CHIP_COLORS[status]}>{t(`site.status.${status}`)}</Chip>
      </div>
      {detail && <span className="text-sm text-muted">{t(`site.findings.${detail}`)}</span>}
    </li>
  );
}

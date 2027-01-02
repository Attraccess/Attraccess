import { Button } from '@attraccess/plugins-frontend-ui';
import { useTestReaderSite } from '@attraccess/react-query-client';
import { useState } from 'react';
import { getBaseUrl } from '../../../api';
import { checkWebSocketInBrowser } from './checkWebSocketInBrowser';
import type { SiteFinding } from './findings';
import { SiteTestResult } from './SiteTestResult';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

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
      <div role="status">{finding && !isRunning && <SiteTestResult finding={finding} />}</div>
    </div>
  );
}

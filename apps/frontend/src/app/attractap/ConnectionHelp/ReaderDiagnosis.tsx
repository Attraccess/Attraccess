import { StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useCallback, useEffect, useState } from 'react';
import { currentServer, isSameServer, type ReaderServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import { useAttractapSerialComm } from '../HardwareSetup/SerialConfigurator/Auth';
import { AttractapSerialConfiguratorNetwork } from '../HardwareSetup/SerialConfigurator/Network';
import { CauseExplanation } from './CauseExplanation';
import { deviceCause, type ReaderFinding } from './findings';
import { NetworkName } from './NetworkName';
import { OtherServerNotice } from './OtherServerNotice';
import { ReaderState } from './ReaderState';
import { serverUrl } from './serverUrl';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const POLL_INTERVAL_MS = 3_000;

interface ReaderDiagnosisProps {
  onFinding: (finding: ReaderFinding) => void;
  onPickSign: () => void;
}

/** Reads the cause from a connected, unlocked reader, offers the fix, and follows the reader until it is connected. */
export function ReaderDiagnosis({ onFinding, onPickSign }: Readonly<ReaderDiagnosisProps>) {
  const { t } = useConnectionHelpTranslations();
  const { configuration, fetchConfiguration, refreshStatus, sendAuthedCommand } = useAttractapSerialComm();
  const [readFailed, setReadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        await refreshStatus();
        if (!cancelled) setReadFailed(false);
      } catch (error) {
        console.error('Failed to read the connection status of the reader', error);
        if (!cancelled) setReadFailed(true);
      }
      if (!cancelled) timer = setTimeout(read, POLL_INTERVAL_MS);
    };
    void read();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refreshStatus]);

  const status = configuration?.apiStatus;
  const cause = status ? deviceCause(status) : null;
  useEffect(() => {
    if (!status) return;
    onFinding({
      source: 'device',
      status,
      connected: status.status === 'authenticated',
      causes: cause ? [cause] : [],
    });
  }, [status, cause, onFinding]);

  // Only the Wi-Fi form needs the list of networks, and the search for them takes seconds.
  useEffect(() => {
    if (cause !== 'network') return;
    fetchConfiguration().catch((error) => console.error('Failed to read the Wi-Fi networks of the reader', error));
  }, [cause, fetchConfiguration]);

  const applyServer = useCallback(
    async (server: ReaderServer) => {
      await sendAuthedCommand('api.configuration.set', { ...server });
      await refreshStatus();
    },
    [sendAuthedCommand, refreshStatus],
  );

  const isElsewhere =
    status !== undefined && status.status !== 'authenticated' && !isSameServer(status, currentServer());
  return (
    <div className="flex flex-col gap-4">
      {readFailed && <StatusAlert status={status ? 'warning' : 'danger'} role="alert" title={t('reader.readFailed')} />}
      {status && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted">{t('reader.network')}</dt>
          <dd>
            <NetworkName network={configuration.networkStatus} />
          </dd>
          <dt className="text-muted">{t('reader.server')}</dt>
          <dd className="wrap-anywhere">{status.hostname ? serverUrl(status) : t('reader.notSet')}</dd>
        </dl>
      )}
      {isElsewhere && <OtherServerNotice reader={status} cause={cause} onApply={applyServer} />}
      <div role="status">
        {!status && !readFailed && <TableDataLoadingIndicator label={t('reader.loading')} />}
        {cause && <CauseExplanation cause={cause} />}
        {status && !cause && <ReaderState status={status} onApply={applyServer} onPickSign={onPickSign} />}
      </div>
      {cause === 'network' && <AttractapSerialConfiguratorNetwork />}
    </div>
  );
}

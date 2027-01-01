import { Button, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useCallback, useEffect, useState } from 'react';
import { currentServer, isSameServer, type ReaderServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import {
  useAttractapSerialComm,
  type ApiStatusData,
  type NetworkStatusData,
} from '../HardwareSetup/SerialConfigurator/Auth';
import { AttractapSerialConfiguratorNetwork } from '../HardwareSetup/SerialConfigurator/Network';
import { CauseExplanation } from './CauseExplanation';
import { deviceCause, type ReaderFinding } from './findings';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const POLL_INTERVAL_MS = 3_000;

function serverUrl({ hostname, port, useSSL }: ReaderServer): string {
  return `${useSSL ? 'https' : 'http'}://${hostname}:${port}`;
}

interface ReaderDiagnosisProps {
  onFinding: (finding: ReaderFinding) => void;
  onPickSign: () => void;
}

/** Reads the cause from a connected, unlocked reader, offers the fix, and follows the reader until it is connected. */
export function ReaderDiagnosis({ onFinding, onPickSign }: Readonly<ReaderDiagnosisProps>) {
  const { t } = useConnectionHelpTranslations();
  const { configuration, fetchConfiguration, refreshApiStatus, sendAuthedCommand } = useAttractapSerialComm();
  const [readFailed, setReadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (first: boolean) => {
      try {
        await (first ? fetchConfiguration() : refreshApiStatus());
        if (!cancelled) setReadFailed(false);
      } catch (error) {
        console.error('Failed to read the connection status of the reader', error);
        if (!cancelled) setReadFailed(true);
      }
      if (!cancelled) timer = setTimeout(() => read(false), POLL_INTERVAL_MS);
    };
    void read(true);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fetchConfiguration, refreshApiStatus]);

  const status = configuration?.apiStatus;
  useEffect(() => {
    if (!status) return;
    const cause = deviceCause(status);
    onFinding({
      source: 'device',
      status,
      connected: status.status === 'authenticated',
      causes: cause ? [cause] : [],
    });
  }, [status, onFinding]);

  const applyServer = useCallback(
    async (server: ReaderServer) => {
      await sendAuthedCommand('api.configuration.set', { ...server });
      await refreshApiStatus();
    },
    [sendAuthedCommand, refreshApiStatus],
  );

  if (!configuration || !status) {
    return readFailed ? (
      <StatusAlert status="danger" role="alert" title={t('reader.readFailed')} />
    ) : (
      <TableDataLoadingIndicator label={t('reader.loading')} />
    );
  }

  const cause = deviceCause(status);
  return (
    <div className="flex flex-col gap-4">
      {readFailed && <StatusAlert status="warning" title={t('reader.readFailed')} />}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted">{t('reader.network')}</dt>
        <dd>
          <NetworkName network={configuration.networkStatus} />
        </dd>
        <dt className="text-muted">{t('reader.server')}</dt>
        <dd className="wrap-anywhere">{serverUrl(status)}</dd>
      </dl>
      {!isSameServer(status, currentServer()) && <OtherServerNotice reader={status} onApply={applyServer} />}
      {cause ? <CauseExplanation cause={cause} /> : <ReaderState status={status} onPickSign={onPickSign} />}
      {cause === 'network' && <AttractapSerialConfiguratorNetwork />}
    </div>
  );
}

function NetworkName({ network }: Readonly<{ network: NetworkStatusData }>) {
  const { t } = useConnectionHelpTranslations();
  if (network.ethernet_connected) return t('reader.ethernet');
  if (network.wifi_connected) return t('reader.wifi', { ssid: network.wifi_ssid ?? '' });
  return t('reader.noNetwork');
}

interface OtherServerNoticeProps {
  reader: ReaderServer;
  onApply: (server: ReaderServer) => Promise<void>;
}

function OtherServerNotice({ reader, onApply }: Readonly<OtherServerNoticeProps>) {
  const { t } = useConnectionHelpTranslations();
  const [isApplying, setIsApplying] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = currentServer();

  const apply = async () => {
    setIsApplying(true);
    setFailed(false);
    try {
      await onApply(current);
    } catch (error) {
      console.error('Failed to set the server of the reader', error);
      setFailed(true);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <StatusAlert status="warning" title={t('reader.otherServer.title')}>
      <div className="flex flex-col gap-3">
        <span className="wrap-anywhere">
          {t('reader.otherServer.text', { reader: serverUrl(reader), current: serverUrl(current) })}
        </span>
        <Button
          variant="primary"
          onPress={apply}
          isPending={isApplying}
          className="self-start"
          data-cy="connection-help-apply-server"
        >
          {t('reader.otherServer.apply')}
        </Button>
        {failed && <span role="alert">{t('reader.applyFailed')}</span>}
      </div>
    </StatusAlert>
  );
}

/** What to say while the reader reports no fault. */
function ReaderState({ status, onPickSign }: Readonly<{ status: ApiStatusData; onPickSign: () => void }>) {
  const { t } = useConnectionHelpTranslations();
  if (status.status === 'authenticated') {
    const isHere = isSameServer(status, currentServer());
    return (
      <StatusAlert status="success" title={t(isHere ? 'reader.connected.title' : 'reader.connectedElsewhere.title')}>
        {isHere ? t('reader.connected.text') : t('reader.connectedElsewhere.text', { server: serverUrl(status) })}
      </StatusAlert>
    );
  }
  if (status.status === 'pending_approval') {
    return (
      <StatusAlert status="success" title={t('reader.waiting.title')}>
        {t('reader.waiting.text')}
      </StatusAlert>
    );
  }
  if (!status.diagnosis) {
    return (
      <StatusAlert status="warning" title={t('reader.oldFirmware.title')}>
        <div className="flex flex-col gap-3">
          {t('reader.oldFirmware.text')}
          <Button variant="primary" onPress={onPickSign} className="self-start" data-cy="connection-help-pick-sign">
            {t('reader.methods.signs.title')}
          </Button>
        </div>
      </StatusAlert>
    );
  }
  const state = status.diagnosis.searchingCertificate ? 'searching' : 'trying';
  return (
    <StatusAlert status="accent" title={t(`reader.${state}.title`)}>
      {t(`reader.${state}.text`)}
    </StatusAlert>
  );
}

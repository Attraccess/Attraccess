import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { currentServer, isSameServer, type ReaderServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import type { ApiStatusData } from '../HardwareSetup/SerialConfigurator/Auth';
import { ApplyCurrentServer } from './ApplyCurrentServer';
import { serverUrl } from './serverUrl';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

interface ReaderStateProps {
  status: ApiStatusData;
  onApply: (server: ReaderServer) => Promise<void>;
  onPickSign: () => void;
}

/** What to say while the reader reports no fault. */
export function ReaderState({ status, onApply, onPickSign }: Readonly<ReaderStateProps>) {
  const { t } = useConnectionHelpTranslations();
  if (status.status === 'authenticated') {
    if (isSameServer(status, currentServer())) {
      return (
        <StatusAlert status="success" title={t('reader.connected.title')}>
          {t('reader.connected.text')}
        </StatusAlert>
      );
    }
    return (
      <StatusAlert status="success" title={t('reader.connectedElsewhere.title')}>
        <div className="flex flex-col gap-3">
          <span className="wrap-anywhere">{t('reader.connectedElsewhere.text', { server: serverUrl(status) })}</span>
          <ApplyCurrentServer variant="secondary" onApply={onApply} />
        </div>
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
  if (!status.hostname) return null; // OtherServerNotice says it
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

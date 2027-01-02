import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { currentServer, type ReaderServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import { ApplyCurrentServer } from './ApplyCurrentServer';
import type { HelpCause } from './helpCauses';
import { serverUrl } from './serverUrl';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

/** The causes that the address of this page can solve. */
const ADDRESS_CAUSES: readonly (HelpCause | null)[] = ['address', 'ssl-mismatch', 'unreachable'];

interface OtherServerNoticeProps {
  reader: ReaderServer;
  cause: HelpCause | null;
  onApply: (server: ReaderServer) => Promise<void>;
}

/** An unconnected reader has no server yet, or another one than this page. */
export function OtherServerNotice({ reader, cause, onApply }: Readonly<OtherServerNoticeProps>) {
  const { t } = useConnectionHelpTranslations();
  const isSet = reader.hostname !== '';
  const current = serverUrl(currentServer());
  return (
    <StatusAlert status="warning" title={t(isSet ? 'reader.otherServer.title' : 'reader.noServer.title')}>
      <div className="flex flex-col gap-3">
        <span className="wrap-anywhere">
          {isSet
            ? t('reader.otherServer.text', { reader: serverUrl(reader), current })
            : t('reader.noServer.text', { current })}
        </span>
        <ApplyCurrentServer
          variant={!isSet || ADDRESS_CAUSES.includes(cause) ? 'primary' : 'secondary'}
          onApply={onApply}
        />
      </div>
    </StatusAlert>
  );
}

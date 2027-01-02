import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { currentServer, type ReaderServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const LOOPBACK = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/;

interface ApplyCurrentServerProps {
  variant: 'primary' | 'secondary';
  onApply: (server: ReaderServer) => Promise<void>;
}

/** Sets the address of this page on the reader, unless only this computer can use that address. */
export function ApplyCurrentServer({ variant, onApply }: Readonly<ApplyCurrentServerProps>) {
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

  if (LOOPBACK.test(current.hostname)) return <span>{t('reader.loopback', { host: current.hostname })}</span>;
  return (
    <>
      <Button
        variant={variant}
        onPress={apply}
        isPending={isApplying}
        className="self-start"
        data-cy="connection-help-apply-server"
      >
        {t('reader.otherServer.apply')}
      </Button>
      {failed && <span role="alert">{t('reader.applyFailed')}</span>}
    </>
  );
}

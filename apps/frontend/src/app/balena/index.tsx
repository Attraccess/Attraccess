import { ConfirmableButton, PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ComputerIcon, PowerIcon, RefreshCcwIcon } from 'lucide-react';
import { Card } from '@heroui/react';
import { BalenaIcon } from './balena-icon';
import { useRebootHost, useShutdownHost } from '@attraccess/react-query-client';
import { useToastMessage } from '../../components/toastProvider';
import { ModuleLicenseGate } from '../../components/licenseRefusal/ModuleLicenseGate';
import en from './en.json';
import de from './de.json';

export function BalenaPage() {
  const { t } = useTranslations({ en, de });
  return (
    <ModuleLicenseGate module="balena" title={t('title')} icon={<BalenaIcon width={24} height={24} />}>
      <BalenaHost />
    </ModuleLicenseGate>
  );
}

function BalenaHost() {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const { mutateAsync: shutdownHost } = useShutdownHost();
  const { mutateAsync: rebootHost } = useRebootHost();

  // A failure is reported and rethrown, so the confirmation stays open for a retry.
  const run = async (action: () => Promise<unknown>, errorTitle: string) => {
    try {
      await action();
    } catch (error) {
      toast.error({ title: errorTitle });
      throw error;
    }
  };

  return (
    <>
      <PageHeader title={t('title')} icon={<BalenaIcon width={24} height={24} />} />

      <div className="flex flex-row flex-wrap gap-4">
        <Card className="w-full">
          <Card.Header>
            <PageHeader title={t('hostMachine')} icon={<ComputerIcon />} />
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            <ConfirmableButton
              status="warning"
              label={t('reboot.label')}
              icon={<RefreshCcwIcon />}
              buttonProps={{ variant: 'outline' }}
              onConfirm={() => run(() => rebootHost({}), t('reboot.error'))}
              confirm={{ title: t('reboot.title'), message: t('reboot.message') }}
            />
            <ConfirmableButton
              status="error"
              label={t('shutdown.label')}
              icon={<PowerIcon />}
              buttonProps={{ variant: 'outline' }}
              onConfirm={() => run(() => shutdownHost({}), t('shutdown.error'))}
              confirm={{ title: t('shutdown.title'), message: t('shutdown.message') }}
            />
          </Card.Content>
        </Card>
      </div>
    </>
  );
}

// Tab "Firmware": installed and latest version, the update and how far it is. Nothing is installed by itself.
import { Button, ConfirmableButton, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Card, ProgressBar } from '@heroui/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { abortFirmware, checkFirmware, getFirmware, installFirmware } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { ErrorAlert } from '../shared/ErrorAlert';

export function FirmwareTab({ deviceId }: { deviceId: string }) {
  const { t } = useZigbeeTranslations();
  const firmware = useQuery({
    queryKey: ['zigbee2mqtt', 'firmware', deviceId],
    queryFn: () => getFirmware(deviceId),
    refetchInterval: 3_000,
  });
  const reload = () => firmware.refetch();
  const check = useMutation({ mutationFn: () => checkFirmware(deviceId), onSuccess: reload });
  const install = useMutation({ mutationFn: () => installFirmware(deviceId), onSuccess: reload });
  const abort = useMutation({ mutationFn: () => abortFirmware(deviceId), onSuccess: reload });
  const online = firmware.data?.online === true;
  const { reset: resetCheck } = check;
  const { reset: resetInstall } = install;
  const { reset: resetAbort } = abort;
  // Why something did not work while Zigbee2MQTT was away is over once it is back.
  useEffect(() => {
    if (!online) return;
    resetCheck();
    resetInstall();
    resetAbort();
  }, [online, resetCheck, resetInstall, resetAbort]);

  if (firmware.isPending) return <TableDataLoadingIndicator />;
  if (firmware.error) return <ErrorAlert error={firmware.error} />;
  const state = firmware.data;
  if (!state.supported) return <StatusAlert status="default">{t('firmware.unsupported')}</StatusAlert>;
  const updating = state.state === 'updating';
  const available = state.state === 'available';
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          {updating
            ? state.progress === null
              ? t('firmware.installing')
              : t('firmware.installingProgress', { progress: Math.round(state.progress) })
            : available
              ? t('firmware.available')
              : state.state === 'idle'
                ? t('firmware.current')
                : t('plugin.tabs.firmware')}
        </Card.Title>
        {updating && state.remainingSeconds !== null && (
          <Card.Description>
            {t('firmware.remaining', { count: Math.max(1, Math.round(state.remainingSeconds / 60)) })}
          </Card.Description>
        )}
      </Card.Header>
      <Card.Content className="zz:flex zz:flex-col zz:gap-3">
        {updating && (
          <ProgressBar aria-label={t('firmware.installing')} value={state.progress ?? 0}>
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        )}
        <dl className="zz:grid zz:grid-cols-[auto_1fr] zz:gap-x-4 zz:gap-y-1">
          <dt className="zz:text-muted">{t('firmware.installed')}</dt>
          <dd>{state.installedVersion ?? t('firmware.unknown')}</dd>
          <dt className="zz:text-muted">{t('firmware.latest')}</dt>
          <dd>{state.latestVersion ?? t('firmware.unknown')}</dd>
        </dl>
        {check.data && !check.data.available && state.state === 'idle' && (
          <StatusAlert status="default">{t('firmware.none')}</StatusAlert>
        )}
        {state.updated && <StatusAlert status="success">{t('firmware.done')}</StatusAlert>}
        {state.error && (
          <StatusAlert status="danger" title={t('firmware.failed')}>
            {state.error}
          </StatusAlert>
        )}
        <ErrorAlert error={check.error ?? install.error ?? abort.error} />
      </Card.Content>
      <Card.Footer className="zz:flex zz:flex-wrap zz:gap-2">
        {!updating && (
          <Button variant="secondary" isPending={check.isPending} onPress={() => check.mutate()}>
            {t('firmware.check')}
          </Button>
        )}
        {available && (
          <ConfirmableButton
            label={t('firmware.install')}
            status="warning"
            confirm={{ title: t('firmware.installTitle'), message: t('firmware.installText') }}
            onConfirm={() => install.mutateAsync()}
            data-cy="zigbee-install-firmware"
          />
        )}
        {updating && (
          <Button variant="secondary" isPending={abort.isPending} onPress={() => abort.mutate()}>
            {t('firmware.abort')}
          </Button>
        )}
      </Card.Footer>
    </Card>
  );
}

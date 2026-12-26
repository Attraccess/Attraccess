// Tab "Firmware": installed and latest version, the update and how far it is. Nothing is installed by itself.
import {
  Button,
  ConfirmableButton,
  ErrorAlert,
  StatusAlert,
  TableDataLoadingIndicator,
} from '@attraccess/plugins-frontend-ui';
import { Card, ProgressBar } from '@heroui/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { abortFirmware, checkFirmware, getFirmware, installFirmware } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { useKeptFocus } from '../shared/useKeptFocus';

/** How long a started update may take to report anything before it can be started again. */
const START_MS = 60_000;

export function FirmwareTab({ deviceId }: { deviceId: string }) {
  const { t } = useZigbeeTranslations();
  const container = useKeptFocus<HTMLDivElement>();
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

  const state = firmware.data;
  const updating = state?.state === 'updating';
  // It started: from here on Zigbee2MQTT says how it goes.
  useEffect(() => {
    if (updating) resetInstall();
  }, [updating, resetInstall]);

  if (!state) return firmware.error ? <ErrorAlert error={firmware.error} /> : <TableDataLoadingIndicator />;
  if (!state.supported) return <StatusAlert status="default">{t('firmware.unsupported')}</StatusAlert>;
  const available = state.state === 'available';
  const starting =
    !updating &&
    install.isSuccess &&
    !state.error &&
    !state.aborted &&
    !state.updated &&
    firmware.dataUpdatedAt < install.submittedAt + START_MS;
  const title = () => {
    if (updating) {
      return state.progress === null
        ? t('firmware.installing')
        : t('firmware.installingProgress', { progress: Math.round(state.progress) });
    }
    if (starting) return t('firmware.starting');
    if (available) return t('firmware.available');
    return t(state.state === 'idle' ? 'firmware.current' : 'plugin.tabs.firmware');
  };
  return (
    <Card ref={container}>
      {/* Without the progress, which would be read every few seconds. */}
      <p role="status" className="zz:sr-only">
        {updating ? t('firmware.installing') : starting ? t('firmware.starting') : ''}
      </p>
      <Card.Header>
        <Card.Title tabIndex={-1} data-focus-fallback className="zz:outline-none">
          {title()}
        </Card.Title>
        {updating && state.remainingSeconds !== null && (
          <Card.Description>
            {t('firmware.remaining', { count: Math.max(1, Math.round(state.remainingSeconds / 60)) })}
          </Card.Description>
        )}
      </Card.Header>
      <Card.Content className="zz:flex zz:flex-col zz:gap-3">
        {updating && (
          <ProgressBar
            aria-label={t('firmware.installing')}
            value={state.progress ?? 0}
            isIndeterminate={state.progress === null}
          >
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
        {state.aborted && <StatusAlert status="default">{t('firmware.aborted')}</StatusAlert>}
        {state.error && !state.aborted && (
          <StatusAlert status="danger" title={t('firmware.failed')}>
            {state.error}
          </StatusAlert>
        )}
        <ErrorAlert error={check.error ?? install.error ?? abort.error ?? firmware.error} />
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
            isPending={starting}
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

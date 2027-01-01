import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { Button, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useRetrySetupMutation, useSetupQuery, useStopSetupMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { DoneScreen } from './DoneScreen';
import { FailureScreen } from './FailureScreen';
import { RunningScreen } from './RunningScreen';
import { StopSetupButton } from './StopSetupButton';
import { StoppedScreen } from './StoppedScreen';
import type { StoredSetup } from './SetupWizard';

interface SetupFollowProps {
  id: number;
  onAdded: (deviceId: string) => void;
  /** Back to the start; with a stored setup, straight to entering the password of its controller. */
  onRestart: (stored?: StoredSetup) => void;
}

/** One stored setup, followed until it is done, failed or stopped. */
export function SetupFollow({ id, onAdded, onRestart }: SetupFollowProps) {
  const { t } = useWagoTranslations();
  const query = useSetupQuery(id);
  const retry = useRetrySetupMutation(id);
  const stop = useStopSetupMutation(id);
  const setup = query.data;

  if (!setup) {
    if (!query.isError) return <TableDataLoadingIndicator />;
    const gone = query.error instanceof PluginApiError && query.error.status === 404;
    return (
      <div className="wg:flex wg:flex-col wg:items-start wg:gap-3">
        <p role="alert">{t(gone ? 'setup.notFound.title' : 'setup.loadFailed')}</p>
        {gone ? (
          <Button onPress={() => onRestart()}>{t('setup.notFound.again')}</Button>
        ) : (
          <Button isPending={query.isFetching} onPress={() => void query.refetch()}>
            {t('setup.failure.retry')}
          </Button>
        )}
      </div>
    );
  }
  const stopButton = <StopSetupButton erased={setup.erased} failed={stop.isError} onStop={() => stop.mutateAsync()} />;
  switch (setup.state) {
    case 'running':
      return <RunningScreen setup={setup} stop={stopButton} />;
    case 'done':
      return <DoneScreen setup={setup} onAdded={onAdded} />;
    case 'stopped':
      return <StoppedScreen erased={setup.erased} leftovers={setup.leftovers} onRestart={() => onRestart()} />;
    case 'failed': {
      // The server answers a retry that another operation blocks without changing the setup.
      const busy = retry.data && retry.data.ok === false && retry.data.failure.code === 'controller-busy';
      const failure = busy && retry.data.ok === false ? retry.data.failure : setup.failure;
      return (
        <FailureScreen
          failure={failure ?? { code: 'step-failed', step: setup.step, exitCode: null, at: setup.createdAt }}
          address={setup.address}
          model={setup.model}
          firmware={setup.firmware}
          erased={setup.erased}
          retrying={retry.isPending}
          notice={retry.isError && <StatusAlert status="danger" role="alert" title={t('setup.requestFailed')} />}
          onRetry={() => retry.mutate()}
          onBack={() => onRestart()}
          onPassword={() => onRestart(setup)}
          stop={stopButton}
        />
      );
    }
  }
}

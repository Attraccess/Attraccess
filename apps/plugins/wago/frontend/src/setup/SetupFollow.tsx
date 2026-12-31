import { Button, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useRetrySetupMutation, useSetupQuery, useStopSetupMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';
import { DoneScreen } from './DoneScreen';
import { FailureScreen } from './FailureScreen';
import { RunningScreen } from './RunningScreen';
import { StopSetupButton } from './StopSetupButton';
import { StoppedScreen } from './StoppedScreen';

interface SetupFollowProps {
  id: number;
  onAdded: (deviceId: string) => void;
  /** Back to the start; with an address, straight to entering its password. */
  onRestart: (passwordFor?: string) => void;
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
    return (
      <div className="wg:flex wg:flex-col wg:items-start wg:gap-3">
        <p role="alert">{t('setup.notFound.title')}</p>
        <Button onPress={() => onRestart()}>{t('setup.notFound.again')}</Button>
      </div>
    );
  }
  switch (setup.state) {
    case 'running':
      return (
        <RunningScreen setup={setup} stop={<StopSetupButton erased={setup.erased} onStop={() => stop.mutate()} />} />
      );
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
          onRetry={() => retry.mutate()}
          onBack={() => onRestart()}
          onPassword={() => onRestart(setup.address)}
          stop={<StopSetupButton erased={setup.erased} onStop={() => stop.mutate()} />}
        />
      );
    }
  }
}

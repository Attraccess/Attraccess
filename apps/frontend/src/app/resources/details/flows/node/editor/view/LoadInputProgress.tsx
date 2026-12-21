import { Alert, AlertContent, AlertDescription, AlertIndicator, AlertTitle, Spinner } from '@heroui/react';
import type { FlowTestStateDto } from '@attraccess/react-query-client';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatCountdown } from '../../../editSession/formatClockTime';
import { testPhase } from '../../../editSession/testPhase';
import { useNow } from '../../../editSession/useNow';
import editSessionDe from '../../../editSession/de.json';
import editSessionEn from '../../../editSession/en.json';

interface Props {
  /** The "Load input data" test of this step. */
  test: FlowTestStateDto;
  onStop: () => Promise<void>;
}

/**
 * In the node dialog while a "Load input data" test of this step waits or runs: that the steps before it run for
 * real, how long it still waits, and a way to stop it. The test card above the canvas says the same, but the dialog
 * covers it. Mounted while the test is active; ticks every second for the countdown.
 */
export function LoadInputProgress({ test, onStop }: Readonly<Props>) {
  const { t } = useTranslations({ en: editSessionEn, de: editSessionDe });
  // Mounted only while the test is active: the countdown ticks here, not in the whole Input zone.
  const now = useNow(true);
  const phase = testPhase(test, now);
  if (phase !== 'waiting' && phase !== 'running') return null;

  return (
    <Alert status="accent" data-cy="node-editor-load-input-progress">
      <AlertIndicator>
        <Spinner size="sm" />
      </AlertIndicator>
      <AlertContent>
        <AlertTitle>{phase === 'waiting' ? t('test.waitingForThisInput') : t('test.running')}</AlertTitle>
        <AlertDescription>
          <span className="flex flex-col gap-1">
            {phase === 'waiting' ? (
              <span role="timer" aria-live="off">
                {t('test.countdown', { time: formatCountdown(Date.parse(test.expiresAt) - now) })}
              </span>
            ) : null}
            <span className="text-xs text-muted">{t('test.warning')}</span>
            <span>
              <Button size="sm" variant="secondary" onPress={() => void onStop()} data-cy="node-editor-stop-test">
                {t('test.stop')}
              </Button>
            </span>
          </span>
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}

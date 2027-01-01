// Pause, resume, cancel and light, as far as the person may and the printer can.
import { useState } from 'react';
import { Button, ConfirmableButton, StatusDialog } from '@attraccess/plugins-frontend-ui';
import { LightbulbIcon, PauseIcon, PlayIcon, SquareIcon } from 'lucide-react';
import { PrintersApiError, sendCommand, type MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { isRunning } from '../shared/format';
import { HelpLink } from '../shared/HelpLink';

export function PrintControls({ view, onDone }: { view: MachineView; onDone: () => unknown }) {
  const { t, language } = usePrinterTranslations();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const { rights, capabilities } = view;
  const usable = view.online && view.controllable;

  const send = async (action: 'pause' | 'resume' | 'cancel' | 'light', on?: boolean) => {
    setBusy(action);
    try {
      await sendCommand(view.printerId, action, on);
      await onDone();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(null);
    }
  };

  const pause = usable && rights.control && capabilities.includes('pause');
  const cancel = usable && rights.cancel && capabilities.includes('cancel') && isRunning(view.state);
  const light = usable && rights.control && capabilities.includes('light');
  return (
    <>
      {pause && view.state === 'printing' && (
        <Button
          variant="secondary"
          onPress={() => void send('pause')}
          isPending={busy === 'pause'}
          data-cy="printers-pause"
        >
          <PauseIcon className="pr:size-4" /> {t('card.pause')}
        </Button>
      )}
      {pause && view.state === 'paused' && (
        <Button
          variant="primary"
          onPress={() => void send('resume')}
          isPending={busy === 'resume'}
          data-cy="printers-resume"
        >
          <PlayIcon className="pr:size-4" /> {t('card.resume')}
        </Button>
      )}
      {cancel && (
        <ConfirmableButton
          label={t('card.cancel')}
          icon={<SquareIcon className="pr:size-4" />}
          status="error"
          confirm={{
            title: t('card.cancelTitle'),
            message: t('card.cancelText'),
            confirmLabel: t('card.cancel'),
            cancelLabel: t('card.keep'),
          }}
          onConfirm={() => send('cancel')}
          isPending={busy === 'cancel'}
          data-cy="printers-cancel"
        />
      )}
      {light && (
        <Button
          variant="tertiary"
          onPress={() => void send('light', !view.light)}
          isPending={busy === 'light'}
          data-cy="printers-light"
        >
          <LightbulbIcon className="pr:size-4" /> {t(view.light ? 'card.lightOff' : 'card.lightOn')}
        </Button>
      )}
      <StatusDialog
        isOpen={error !== null}
        onClose={() => setError(null)}
        status="error"
        title={t('card.commandFailed')}
      >
        {error !== null && errorText(error, language)}
        {error instanceof PrintersApiError && error.help && (
          <p>
            <HelpLink url={error.help} />
          </p>
        )}
      </StatusDialog>
    </>
  );
}

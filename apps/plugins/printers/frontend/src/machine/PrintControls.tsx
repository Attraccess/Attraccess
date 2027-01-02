// Pause, resume and cancel, as far as the person may and the printer can.
import { Button, ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { PauseIcon, PlayIcon, SquareIcon } from 'lucide-react';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { isRunning } from '../shared/format';
import { CommandError } from './CommandError';
import { useCommand } from './useCommand';

export function PrintControls({ view, onDone }: { view: MachineView; onDone: () => unknown }) {
  const { t } = usePrinterTranslations();
  const { send, busy, error, clearError } = useCommand(view.printerId, onDone);
  const { rights, capabilities } = view;
  const usable = view.online && view.controllable;
  const pause = usable && rights.control && capabilities.includes('pause');
  const cancel = usable && rights.cancel && capabilities.includes('cancel') && isRunning(view.state);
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
          // The printer would go on without its filament.
          isDisabled={view.filament.operation !== null}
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
          buttonProps={{ variant: 'danger-soft' }}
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
      <CommandError error={error} onClose={clearError} />
    </>
  );
}

import { ToggleButton } from '@heroui/react';
import { LightbulbIcon } from 'lucide-react';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { CommandError } from './CommandError';
import { useCommand } from './useCommand';

/** The chamber light as a small switch; nothing where the person or the printer cannot switch it. */
export function LightButton({ view, onDone }: { view: MachineView; onDone: () => unknown }) {
  const { t } = usePrinterTranslations();
  const command = useCommand(view.printerId, onDone);
  if (!view.online || !view.controllable || !view.rights.control || !view.capabilities.includes('light')) return null;
  return (
    <>
      <ToggleButton
        isIconOnly
        variant="ghost"
        aria-label={t('card.light')}
        isSelected={!!view.light}
        isDisabled={command.busy !== null}
        onChange={(on) => void command.send('light', on)}
        data-cy="printers-light"
      >
        <LightbulbIcon className="pr:size-5" />
      </ToggleButton>
      <CommandError error={command.error} onClose={command.clearError} />
    </>
  );
}

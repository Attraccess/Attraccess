// The buttons to the filament and to movement and heat, with their dialogs.
import { useState } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { CylinderIcon, MoveIcon } from 'lucide-react';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { canHandle, offersFilament, offersMachine } from './canHandle';
import { FilamentDialog } from './FilamentDialog';
import { MachineDialog } from './MachineDialog';

export function HandlingButtons({ view, onDone }: { view: MachineView; onDone: () => unknown }) {
  const { t } = usePrinterTranslations();
  const [open, setOpen] = useState<'filament' | 'machine' | null>(null);
  const usable = canHandle(view);
  const machine = offersMachine(view);
  const close = () => setOpen(null);
  return (
    <>
      {usable && offersFilament(view) && (
        <Button variant="secondary" onPress={() => setOpen('filament')} data-cy="printers-filament">
          <CylinderIcon className="pr:size-4" /> {t('card.filament')}
        </Button>
      )}
      {usable && machine && (
        <Button variant="secondary" onPress={() => setOpen('machine')} data-cy="printers-machine">
          <MoveIcon className="pr:size-4" /> {t('card.machine')}
        </Button>
      )}
      {open === 'filament' && (
        <FilamentDialog
          view={view}
          onDone={onDone}
          onClose={close}
          onHeat={machine ? () => setOpen('machine') : undefined}
        />
      )}
      {open === 'machine' && <MachineDialog view={view} onDone={onDone} onClose={close} />}
    </>
  );
}

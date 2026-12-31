// What can be done with the chosen slot.
import { useState } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { ArrowDownToLineIcon, ArrowUpFromLineIcon, PaletteIcon, ScanLineIcon } from 'lucide-react';
import type { MachineView, MaterialSlot } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { isWorking } from './canHandle';
import { OperateButton } from './OperateButton';
import { SlotSettings } from './SlotSettings';
import type { Operate } from './useOperate';

export function SlotActions({ view, slot, operate }: { view: MachineView; slot: MaterialSlot; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const [editing, setEditing] = useState(false);
  const { capabilities } = view;
  const working = isWorking(view);
  const external = slot.changer === null || slot.changer === undefined;
  const canSet = capabilities.includes('slot-settings');
  if (editing && canSet && !slot.identified)
    return <SlotSettings slot={slot} operate={operate} onDone={() => setEditing(false)} />;
  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        {capabilities.includes('load') &&
          (slot.active ? (
            <OperateButton operate={operate} name="unload" operations={[{ action: 'unload' }]} isDisabled={working}>
              <ArrowUpFromLineIcon className="pr:size-4" /> {t('filament.unload')}
            </OperateButton>
          ) : (
            <OperateButton
              operate={operate}
              name="load"
              variant="primary"
              operations={[{ action: 'load', slot: slot.slot }]}
              // The printer does not see whether a spool hangs on the holder beside it.
              isDisabled={working || (!slot.loaded && !external)}
            >
              <ArrowDownToLineIcon className="pr:size-4" /> {t('filament.load')}
            </OperateButton>
          ))}
        {canSet && !slot.identified && (
          <Button
            variant="secondary"
            onPress={() => setEditing(true)}
            isDisabled={working || (!slot.loaded && !external)}
            data-cy="printers-slot-edit"
          >
            <PaletteIcon className="pr:size-4" /> {t('filament.change')}
          </Button>
        )}
        {capabilities.includes('rfid') && !external && (
          <OperateButton
            operate={operate}
            name="rfid"
            operations={[{ action: 'rfid', slot: slot.slot }]}
            isDisabled={working || !slot.loaded}
          >
            <ScanLineIcon className="pr:size-4" /> {t('filament.readSpool')}
          </OperateButton>
        )}
      </div>
      {canSet && slot.identified && <p className="pr:text-sm pr:text-muted">{t('filament.identified')}</p>}
    </div>
  );
}

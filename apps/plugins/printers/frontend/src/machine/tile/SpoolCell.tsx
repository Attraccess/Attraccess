// One slot: its spool, what is on it, and the buttons that belong to it. The spool itself does nothing when pressed.
import { Button } from '@attraccess/plugins-frontend-ui';
import { PencilIcon } from 'lucide-react';
import { moveOf } from '../../../../shared/filament/change';
import { isExternalSlot, isFilled, slotLabel } from '../../../../shared/filament/layout';
import type { MachineView, MaterialSlot } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { isReady } from '../../../../shared/machine/canHandle';
import { OperateButton } from './OperateButton';
import { colorText, remainingText } from './slotText';
import { Spool } from './Spool';
import type { Operate } from './useOperate';

const MOVES = { load: 'filament.loadingNow', unload: 'filament.unloadingNow' } as const;

export function SpoolCell({
  view,
  slot,
  operate,
  onEdit,
}: {
  view: MachineView;
  slot: MaterialSlot;
  operate: Operate;
  onEdit: (slot: number) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const { capabilities, rights, controllable } = view;
  const label = slotLabel(slot);
  const external = isExternalSlot(slot);
  const filled = isFilled(slot);
  const inCharge = rights.control && controllable;
  const ready = isReady(view);
  // The printer does not see whether a spool hangs on the holder beside it.
  const usable = filled || external;
  const mayEdit = inCharge && usable && (capabilities.includes('slot-settings') || capabilities.includes('rfid'));
  const moves = moveOf(slot, view.filament.operation, view.materials);
  return (
    <li
      className="pr:relative pr:flex pr:min-w-0 pr:flex-col pr:items-center pr:text-center pr:text-sm"
      aria-label={external ? t('card.externalSpool') : label}
      data-cy={`printers-slot-${slot.slot}`}
    >
      <span className="pr:max-w-full pr:truncate pr:text-[13px] pr:font-semibold" title={slot.name}>
        {label}
      </span>
      <span className="pr:relative">
        <Spool
          className="pr:my-0.5 pr:w-14.5 pr:@lg:w-18"
          color={slot.color}
          percent={slot.remainingPercent}
          isEmpty={!filled}
        />
        {mayEdit && (
          <Button
            isIconOnly
            size="sm"
            variant="outline"
            className="pr:absolute pr:z-10 pr:-top-1 pr:-right-2.5 pr:size-7 pr:min-w-0 pr:rounded-full pr:bg-surface pr:p-0 pr:text-accent-soft-foreground pr:shadow-sm pr:@lg:size-8"
            aria-label={t('filament.edit', { slot: label })}
            isDisabled={!ready}
            onPress={() => onEdit(slot.slot)}
            data-cy={`printers-slot-edit-${slot.slot}`}
          >
            <PencilIcon className="pr:size-3.5" />
          </Button>
        )}
      </span>
      <span className="pr:max-w-full pr:truncate pr:text-xs pr:leading-5 pr:font-semibold pr:@lg:text-sm">
        {slot.type ?? t(filled ? 'filament.unknown' : external ? 'filament.notSet' : 'filament.empty')}
      </span>
      <span className="pr:min-h-lh pr:max-w-full pr:truncate pr:text-xs pr:text-muted pr:@lg:text-[13px]">
        {colorText(slot, t)}
      </span>
      <span className="pr:min-h-lh pr:max-w-full pr:truncate pr:text-xs pr:text-muted pr:tabular-nums pr:@lg:text-[13px]">
        {remainingText(slot, t, language)}
      </span>
      <span className="pr:mt-1.5 pr:grid pr:min-h-9 pr:w-full pr:max-w-22 pr:place-items-center pr:px-0.5">
        {moves || slot.active ? (
          <span className="pr:text-[13px] pr:font-semibold pr:text-accent-soft-foreground">
            {t(moves ? MOVES[moves] : 'filament.loaded')}
          </span>
        ) : (
          inCharge &&
          usable &&
          capabilities.includes('load') && (
            <OperateButton
              operate={operate}
              name={`load-${slot.slot}`}
              fullWidth
              className="pr:min-w-0 pr:px-1"
              aria-label={t('filament.loadSlot', { slot: label })}
              isDisabled={!ready}
              operations={[{ action: 'load', slot: slot.slot }]}
            >
              {t('filament.load')}
            </OperateButton>
          )
        )}
      </span>
    </li>
  );
}

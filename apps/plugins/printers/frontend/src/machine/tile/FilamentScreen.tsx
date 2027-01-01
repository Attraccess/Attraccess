// The spools, the way of the filament into the print head, and what is loaded. Editing a spool and drying lie over it.
import { useEffect, useRef, useState } from 'react';
import { isFilled, layoutOf } from '../../../../shared/filament/layout';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { isReady } from '../../../../shared/machine/canHandle';
import { DryView } from './DryView';
import { LoadedBar } from './LoadedBar';
import { ManualFilament } from './ManualFilament';
import { SlotEditor } from './SlotEditor';
import { SpoolCell } from './SpoolCell';
import { SpoolLines } from './SpoolLines';
import { UnitHeader } from './UnitHeader';
import { UnknownSpool } from './UnknownSpool';
import type { Operate } from './useOperate';

const isGone = (element: Element): boolean => !element.isConnected || element.matches(':disabled');

export function FilamentScreen({
  view,
  operate,
  onHeat,
}: {
  view: MachineView;
  operate: Operate;
  /** Leads to temperatures and pushing filament. */
  onHeat: () => void;
}) {
  const { t } = usePrinterTranslations();
  const { materials, filament, capabilities } = view;
  const { units, external } = layoutOf(materials, filament.changers);
  const [chosen, setChosen] = useState<string | null>(null);
  const [over, setOver] = useState<{ slot: number } | { dry: number } | null>(null);
  const spools = useRef<HTMLDivElement>(null);

  // The unit in use comes first, as long as nobody chose another one.
  const unit =
    units.find(({ key }) => key === chosen) ?? units.find(({ slots }) => slots.some((slot) => slot.active)) ?? units[0];
  // A printer that began something meanwhile takes no change of a spool, and the editor does not come back later.
  if (over && 'slot' in over && !isReady(view)) setOver(null);
  const edited = over && 'slot' in over && isReady(view) ? materials.find(({ slot }) => slot === over.slot) : undefined;
  const dried = over && 'dry' in over ? filament.changers.find(({ id }) => id === over.dry) : undefined;
  const close = () => {
    const from = over && ('slot' in over ? `printers-slot-edit-${over.slot}` : 'printers-dry');
    setOver(null);
    // Back to the button that opened it, which was hidden until now.
    setTimeout(() => spools.current?.querySelector<HTMLElement>(`[data-cy="${from}"]`)?.focus({ preventScroll: true }));
  };

  // A button that is pressed may be gone or off a moment later. Who works with the keyboard goes on at the bar below.
  const hadFocus = useRef(false);
  useEffect(() => {
    if (!hadFocus.current || document.activeElement !== document.body) return;
    spools.current?.querySelector<HTMLElement>('[data-cy="printers-loaded"]')?.focus({ preventScroll: true });
  });

  const hasLoad = capabilities.includes('load');
  if (!materials.length && !hasLoad) return <ManualFilament onHeat={onHeat} />;
  const isMoving = !!filament.operation && !['reading', 'homing'].includes(filament.operation.step);
  const cell = (slot: (typeof materials)[number]) => (
    <SpoolCell
      key={slot.slot}
      view={view}
      slot={slot}
      operate={operate}
      onEdit={(number) => setOver({ slot: number })}
    />
  );
  return (
    <div
      className="pr:grid"
      onFocus={() => (hadFocus.current = true)}
      onBlur={({ relatedTarget, target }) => (hadFocus.current = !relatedTarget && isGone(target))}
    >
      <div
        ref={spools}
        inert={!!edited || !!dried}
        className={`pr:min-w-0 pr:[grid-area:1/1] ${edited || dried ? 'pr:invisible' : ''}`}
        data-cy="printers-spools"
      >
        <div className={unit && external ? 'pr:grid pr:grid-cols-[4fr_1fr]' : 'pr:grid'}>
          {unit && (
            <div className="pr:min-w-0 pr:rounded-3xl pr:border pr:border-separator pr:px-0.5 pr:py-1 pr:@lg:px-1.5 pr:@lg:py-2">
              <UnitHeader
                view={view}
                units={units}
                unit={unit}
                onSwitch={setChosen}
                onDry={() => unit.changer && setOver({ dry: unit.changer.id })}
              />
              <ul
                className="pr:flex pr:justify-center pr:*:w-1/4"
                aria-label={unit.changer?.name ?? t('filament.changer')}
              >
                {unit.slots.map(cell)}
              </ul>
            </div>
          )}
          {external && (
            <div className="pr:flex pr:min-w-0 pr:flex-col pr:py-1 pr:@lg:py-2">
              <p className="pr:flex pr:min-h-9 pr:items-center pr:justify-center pr:truncate pr:text-xs pr:text-muted pr:@lg:text-[13px]">
                {t('filament.external')}
              </p>
              {/* In line with the spools of the changer, also when the row above those wraps. */}
              <ul className={unit ? 'pr:mt-auto' : 'pr:mx-auto pr:w-28'} aria-label={t('filament.external')}>
                {cell(external)}
              </ul>
            </div>
          )}
          {!unit && !external && <UnknownSpool view={view} operate={operate} />}
        </div>
        <SpoolLines
          unit={(unit?.slots ?? []).map((slot) => ({ slot, isFilled: isFilled(slot) }))}
          external={
            external ? { slot: external, isFilled: isFilled(external) } : unit ? null : { slot: null, isFilled: true }
          }
          isMoving={isMoving}
          movingSlot={filament.operation?.slot ?? null}
        />
        <LoadedBar view={view} operate={operate} />
      </div>
      {edited && (
        <div className="pr:min-w-0 pr:[grid-area:1/1]">
          <SlotEditor key={edited.slot} view={view} slot={edited} operate={operate} onClose={close} />
        </div>
      )}
      {dried && (
        <div className="pr:min-w-0 pr:[grid-area:1/1]">
          <DryView key={dried.id} view={view} changer={dried} operate={operate} onClose={close} />
        </div>
      )}
    </div>
  );
}

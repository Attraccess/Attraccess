// The spools, the way of the filament into the print head, and what is loaded. Editing a spool and drying lie over it.
import { useEffect, useRef, useState } from 'react';
import { indexOfShown, isFilled, layoutOf } from '../../../../shared/filament/layout';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { isMoving, isReady } from '../../../../shared/machine/canHandle';
import { DryView } from './DryView';
import { ExternalSpool } from './ExternalSpool';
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

  const unit = units.at(indexOfShown(units, chosen));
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

  // A button that is pressed may be gone or off a moment later. Who works with the keyboard goes on at the bar below, or
  // at the heading of what lies over the spools.
  const all = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const next = edited || dried ? 'printers-subview-title' : 'printers-loaded';
  useEffect(() => {
    if (!hadFocus.current || document.activeElement !== document.body) return;
    all.current?.querySelector<HTMLElement>(`[data-cy="${next}"]`)?.focus({ preventScroll: true });
  });

  const hasLoad = capabilities.includes('load');
  if (!materials.length && !hasLoad) return <ManualFilament onHeat={onHeat} />;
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
      ref={all}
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
          {external && <ExternalSpool isBesideUnit={!!unit}>{cell(external)}</ExternalSpool>}
          {!unit && !external && <UnknownSpool view={view} operate={operate} />}
        </div>
        <SpoolLines
          unit={(unit?.slots ?? []).map((slot) => ({ slot, isFilled: isFilled(slot) }))}
          external={
            external ? { slot: external, isFilled: isFilled(external) } : unit ? null : { slot: null, isFilled: true }
          }
          isMoving={isMoving(view)}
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

// Above the spools of a changer: which one it is, its air, and drying. With several of them, the switch between them.
import { ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { DropletIcon } from 'lucide-react';
import type { SlotUnit } from '../../../../shared/filament/layout';
import type { MachineView, MaterialChanger, MaterialSlot } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { isReady } from '../../../../shared/machine/canHandle';

type Unit = SlotUnit<MaterialSlot, MaterialChanger>;

export function UnitHeader({
  view,
  units,
  unit,
  onSwitch,
  onDry,
}: {
  view: MachineView;
  units: Unit[];
  unit: Unit;
  onSwitch: (key: string) => void;
  onDry: () => void;
}) {
  const { t } = usePrinterTranslations();
  const { changer } = unit;
  const humidity = changer?.humidityPercent;
  const drying = changer?.drying;
  const mayDry = drying && view.rights.control && view.controllable && view.capabilities.includes('drying');
  return (
    <div className="pr:flex pr:min-h-9 pr:flex-wrap pr:items-center pr:gap-x-2 pr:gap-y-1 pr:px-1 pr:text-[13px]">
      {units.length > 1 ? (
        <ToggleButtonGroup
          size="sm"
          aria-label={t('filament.units')}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[unit.key]}
          onSelectionChange={(keys) => onSwitch(String([...keys][0]))}
          className="pr:max-w-full pr:overflow-x-auto"
          data-cy="printers-units"
        >
          {units.map((item) => {
            const active = item.slots.find((slot) => slot.active);
            return (
              <ToggleButton key={item.key} id={item.key} className="pr:relative pr:px-2 pr:whitespace-nowrap">
                {item.label}
                {active && (
                  <>
                    <span
                      aria-hidden
                      className="pr:absolute pr:top-0.5 pr:right-0.5 pr:size-2.5 pr:rounded-full pr:border pr:border-surface pr:bg-muted"
                      style={{ backgroundColor: active.color ?? undefined }}
                    />
                    <span className="pr:sr-only">{t('filament.loaded')}</span>
                  </>
                )}
              </ToggleButton>
            );
          })}
        </ToggleButtonGroup>
      ) : (
        <span className="pr:min-w-0 pr:truncate pr:font-semibold">{changer?.name ?? t('filament.changer')}</span>
      )}
      <span className="pr:flex-1" />
      {typeof humidity === 'number' && (
        <span
          className="pr:flex pr:shrink-0 pr:items-center pr:gap-1 pr:text-muted pr:tabular-nums"
          title={t('filament.humidity', { value: humidity })}
        >
          <DropletIcon className={units.length > 1 ? 'pr:hidden pr:size-4 pr:@lg:block' : 'pr:size-4'} aria-hidden />
          <span className="pr:sr-only">{t('filament.humidity', { value: humidity })}</span>
          <span aria-hidden>{Math.round(humidity)} %</span>
        </span>
      )}
      {mayDry && (
        <Button
          size="sm"
          variant={drying.active ? 'primary' : 'secondary'}
          className="pr:ml-auto pr:shrink-0 pr:px-2 pr:@lg:px-2.5"
          // Drying can be stopped whatever the printer does.
          isDisabled={!drying.active && !isReady(view)}
          onPress={onDry}
          data-cy="printers-dry"
        >
          {t(drying.active ? 'filament.dryingNow' : 'filament.dry')}
        </Button>
      )}
    </div>
  );
}
